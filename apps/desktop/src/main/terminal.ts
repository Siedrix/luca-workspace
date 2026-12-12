import { access, chmod, constants, mkdir, stat } from 'fs/promises'
import { delimiter, dirname, isAbsolute, join } from 'path'
import { BrowserWindow } from 'electron'
import { spawn, type IPty } from 'node-pty'
import { builderAttachmentDir } from './attachments'
import { flagSession } from './attention'
import { builderKickoff, git, isSessionFolder, type SetupResult } from './build'
import { BUILDER_HOOK_SETTINGS, hookFile, resetHookFile } from './builder-hooks'
import { findClaude, pathEnv } from './planner'
import { getSession, patchSession } from './sessions'
import { setupCommand, type SetupCommand } from './prepare'
import { scanWorkspace } from './workspace'
import type { BuilderTerminalEvent, BuilderTerminalOpen, Session } from '../shared/types'

/** Output kept per terminal, so switching sessions and back redraws what was on screen. */
const SCROLLBACK_BYTES = 512 * 1024

interface Builder {
  sessionId: string
  /** The running process: the dependency install first, then Claude Code. Null before the first spawn. */
  pty: IPty | null
  output: string
  /** Set when the user stops the builder, so a finished install doesn't go on to start Claude. */
  stopped: boolean
  /** Resolves once the builder is gone (its last process exited). */
  gone: Promise<void>
  finish: (code: number) => void
}

const builders = new Map<string, Builder>()

function emit(event: BuilderTerminalEvent): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('terminal:event', event)
}

let helperChecked: Promise<void> | null = null

/**
 * node-pty's prebuilt macOS `spawn-helper` can be installed without its execute bit, which makes
 * every spawn fail with "posix_spawnp failed". Set it once before the first spawn.
 */
function ensureSpawnHelper(): Promise<void> {
  helperChecked ??= (async () => {
    if (process.platform === 'win32') return
    const root = dirname(require.resolve('node-pty/package.json'))
    for (const dir of [join('prebuilds', `${process.platform}-${process.arch}`), 'build/Release']) {
      // A packaged app runs node-pty from app.asar.unpacked.
      const helper = join(root, dir, 'spawn-helper').replace('app.asar', 'app.asar.unpacked')
      try {
        const { mode } = await stat(helper)
        if ((mode & 0o111) === 0) await chmod(helper, mode | 0o755)
      } catch {
        // Not there in this layout.
      }
    }
  })()
  return helperChecked
}

function newBuilder(sessionId: string): Builder {
  let resolve!: () => void
  const gone = new Promise<void>((done) => (resolve = done))
  const builder: Builder = {
    sessionId,
    pty: null,
    output: '',
    stopped: false,
    gone,
    finish: (code) => {
      if (builders.get(sessionId) === builder) builders.delete(sessionId)
      emit({ sessionId, kind: 'exit', code })
      resolve()
    }
  }
  return builder
}

/** Adds terminal output: kept for redraws (up to SCROLLBACK_BYTES) and sent to the views. */
function write(builder: Builder, data: string): void {
  builder.output = (builder.output + data).slice(-SCROLLBACK_BYTES)
  emit({ sessionId: builder.sessionId, kind: 'data', data })
}

/** A line of our own between processes' output, dimmed so it reads as the app's, not theirs. */
function note(builder: Builder, text: string): void {
  write(builder, `\r\n\x1b[2m${text}\x1b[0m\r\n`)
}

interface PtySize {
  cols: number
  rows: number
}

function spawnPty(
  file: string,
  args: string[],
  cwd: string,
  size: PtySize,
  extraEnv: Record<string, string> = {}
): IPty {
  return spawn(file, args, {
    name: 'xterm-256color',
    cols: Math.max(20, size.cols | 0),
    rows: Math.max(5, size.rows | 0),
    cwd,
    env: {
      ...process.env,
      PATH: pathEnv(),
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      ...extraEnv
    }
  })
}

/** The absolute path of `cmd` on the builder's PATH, or null when it isn't there. */
async function findOnPath(cmd: string): Promise<string | null> {
  if (isAbsolute(cmd)) return cmd
  for (const dir of pathEnv().split(delimiter)) {
    if (!dir) continue
    const path = join(dir, cmd)
    try {
      await access(path, constants.X_OK)
      return path
    } catch {
      // try the next one
    }
  }
  return null
}

/**
 * Runs the worktree's dependency install in the builder's terminal and resolves with how it went.
 * Resolves with null when the builder was stopped meanwhile.
 */
async function runSetup(
  builder: Builder,
  setup: SetupCommand,
  cwd: string,
  size: PtySize
): Promise<SetupResult | null> {
  note(builder, `\u25b8 Preparing worktree: ${setup.label}`)
  let pty: IPty
  try {
    const file = await findOnPath(setup.cmd)
    if (!file) throw new Error(`${setup.cmd} was not found on PATH.`)
    pty = spawnPty(file, setup.args, cwd, size)
  } catch (err) {
    if (builder.stopped) return null
    note(
      builder,
      `\u2717 ${setup.label} failed (${(err as Error).message}). Starting Claude Code anyway.`
    )
    return { label: setup.label, ok: false }
  }
  builder.pty = pty
  // Stopped between the header and the spawn: end the install right away.
  if (builder.stopped) pty.kill()
  pty.onData((data) => write(builder, data))
  const code = await new Promise<number>((done) => pty.onExit(({ exitCode }) => done(exitCode)))
  if (builder.stopped) return null
  if (code === 0) {
    note(builder, '\u2713 Dependencies installed')
    return { label: setup.label, ok: true }
  }
  note(builder, `\u2717 ${setup.label} failed (exit ${code}). Starting Claude Code anyway.`)
  return { label: setup.label, ok: false, code }
}

/**
 * Starts Claude Code in the builder. The first start uses `--session-id` with the plan as the
 * opening prompt (and how the setup went); later starts `--resume` the same conversation.
 * Marks the builder started only once Claude is running, so an app closed mid-install repeats the
 * setup next time instead of resuming a conversation that never began.
 */
async function startClaude(
  builder: Builder,
  root: string,
  session: Session,
  cwd: string,
  size: PtySize,
  setup?: SetupResult
): Promise<void> {
  const sessionId = builder.sessionId
  const builderSessionId = session.builderSessionId as string
  // Dropped files are copied into the session's attachments folder inside the work folder (already
  // trusted, so no trust prompt); Claude Code may read it and nothing else outside cwd.
  // `--add-dir` takes several values, so the next option ends its list.
  const attachments = builderAttachmentDir(root, sessionId)
  await mkdir(attachments, { recursive: true })
  // Hooks report finished turns and prompts waiting on the user (see builder-hooks.ts). Old lines
  // are dropped first so they aren't replayed.
  await resetHookFile(sessionId)
  const resume = Boolean(session.builderStartedAt)
  const args = [
    '--settings',
    BUILDER_HOOK_SETTINGS,
    '--add-dir',
    attachments,
    ...(resume
      ? ['--resume', builderSessionId]
      : ['--session-id', builderSessionId, await builderKickoff(root, session, setup)])
  ]
  const file = await findClaude()
  if (builder.stopped) return builder.finish(0)

  const pty = spawnPty(file, args, cwd, size, { LUCA_HOOK_FILE: hookFile(sessionId) })
  builder.pty = pty
  if (!resume) {
    await patchSession(root, sessionId, () => ({ builderStartedAt: new Date().toISOString() }))
  }
  pty.onData((data) => write(builder, data))
  pty.onExit(({ exitCode }) => {
    builder.finish(exitCode)
    // An exit the user didn't ask for (Stop sets `stopped`) means it died on its own.
    if (!builder.stopped && exitCode !== 0) {
      void flagSession(root, sessionId, 'error', `Builder exited with code ${exitCode}`)
    }
  })
}

/**
 * A moved session's builder runs in the repo checkout, so only while it's on the session branch.
 * Throws when the checkout is on another branch (or a detached HEAD).
 */
async function requireOnBranch(
  repo: { name: string; path: string },
  session: Session
): Promise<void> {
  const current = await git(repo.path, 'branch', '--show-current').catch(() => '')
  if (current !== session.branch) {
    throw new Error(
      `${repo.name} is on ${current || 'a detached HEAD'}, not ${session.branch}. Use Move to branch first.`
    )
  }
}

/** The repo a moved session's builder runs in. */
async function movedRepo(root: string, session: Session): Promise<{ name: string; path: string }> {
  const repo = (await scanWorkspace(root)).repos.find((r) => r.name === session.repo)
  if (!repo) throw new Error(`${String(session.repo)} is not a repo in the work folder.`)
  return repo
}

/**
 * Attaches to the session's builder terminal, starting real Claude Code in its worktree if it
 * isn't running. On the first start of a building session it first installs the worktree's
 * dependencies in the same terminal, then starts Claude whether or not that worked. Returns the
 * output so far, to redraw the screen.
 */
export async function openBuilder(
  root: string,
  sessionId: string,
  cols: number,
  rows: number
): Promise<BuilderTerminalOpen> {
  const existing = builders.get(sessionId)
  if (existing) {
    // The repo checkout may have changed branch under a moved builder: stop it rather than show
    // a Claude working on the wrong branch.
    const current = await getSession(root, String(sessionId))
    const repo =
      current?.phase === 'moved'
        ? (await scanWorkspace(root)).repos.find((r) => r.name === current.repo)
        : undefined
    if (current && repo) {
      try {
        await requireOnBranch(repo, current)
      } catch (err) {
        stopBuilder(sessionId)
        throw err
      }
    }
    if (cols > 0 && rows > 0) existing.pty?.resize(cols | 0, rows | 0)
    return { output: existing.output, running: true }
  }

  const session = await getSession(root, String(sessionId))
  if (!session) throw new Error('Session not found.')
  if (session.archivedAt) throw new Error('This session is archived.')
  if (!session.builderSessionId) throw new Error('This session has no builder yet.')
  // While building, the builder runs in the session's worktree; once moved, in the repo itself.
  let cwd: string
  if (session.phase === 'building') {
    if (!isSessionFolder(session.worktree)) throw new Error('This session has no worktree.')
    cwd = session.worktree
  } else if (session.phase === 'moved') {
    const repo = await movedRepo(root, session)
    // One checkout per repo: Claude resumes only while it's on this session's branch.
    await requireOnBranch(repo, session)
    cwd = repo.path
  } else {
    throw new Error('This session is still planning.')
  }

  const firstBuild = !session.builderStartedAt && session.phase === 'building'
  const setup = firstBuild ? await setupCommand(cwd) : null
  // Another call may have started the builder while this one was reading.
  const raced = builders.get(sessionId)
  if (raced) return { output: raced.output, running: true }

  const size = { cols, rows }
  await ensureSpawnHelper()
  // Registered before anything spawns, so a view that attaches meanwhile joins this builder.
  const builder = newBuilder(sessionId)
  builders.set(sessionId, builder)

  if (!setup) {
    try {
      await startClaude(builder, root, session, cwd, size)
    } catch (err) {
      if (builders.get(sessionId) === builder) builders.delete(sessionId)
      throw err
    }
    return { output: builder.output, running: true }
  }

  void (async () => {
    const result = await runSetup(builder, setup, cwd, size)
    if (!result) return builder.finish(0)
    await startClaude(builder, root, session, cwd, size, result)
  })().catch((err: unknown) => {
    note(builder, `\u2717 Couldn't start Claude Code: ${(err as Error).message}`)
    builder.finish(1)
    if (!builder.stopped) {
      void flagSession(
        root,
        sessionId,
        'error',
        `Couldn't start Claude Code: ${(err as Error).message}`
      )
    }
  })
  return { output: builder.output, running: true }
}

export function writeBuilder(sessionId: string, data: string): void {
  if (typeof data === 'string') builders.get(String(sessionId))?.pty?.write(data)
}

export function resizeBuilder(sessionId: string, cols: number, rows: number): void {
  const builder = builders.get(String(sessionId))
  if (builder && cols > 0 && rows > 0) builder.pty?.resize(cols | 0, rows | 0)
}

export function stopBuilder(sessionId: string): void {
  const builder = builders.get(String(sessionId))
  if (!builder) return
  builder.stopped = true
  builder.pty?.kill()
}

/** Stops the builder and resolves once its process has exited (or after `timeoutMs`). */
export function stopBuilderAndWait(sessionId: string, timeoutMs = 5000): Promise<void> {
  const builder = builders.get(String(sessionId))
  if (!builder) return Promise.resolve()
  builder.stopped = true
  return new Promise((done) => {
    const timer = setTimeout(() => {
      builder.pty?.kill('SIGKILL')
      done()
    }, timeoutMs)
    void builder.gone.then(() => {
      clearTimeout(timer)
      done()
    })
    builder.pty?.kill()
  })
}

export function stopAllBuilders(): void {
  for (const builder of builders.values()) {
    builder.stopped = true
    builder.pty?.kill()
  }
}

export function runningBuilders(): string[] {
  return [...builders.keys()]
}
