import { chmod, mkdir, stat } from 'fs/promises'
import { dirname, join } from 'path'
import { BrowserWindow } from 'electron'
import { spawn, type IPty } from 'node-pty'
import { builderAttachmentDir } from './attachments'
import { flagSession } from './attention'
import { builderKickoff, isSessionFolder } from './build'
import { BUILDER_HOOK_SETTINGS, hookFile, resetHookFile } from './builder-hooks'
import { findClaude, pathEnv } from './planner'
import { getSession, patchSession } from './sessions'
import { scanWorkspace } from './workspace'
import type { BuilderTerminalEvent, BuilderTerminalOpen } from '../shared/types'

/** Output kept per terminal, so switching sessions and back redraws what was on screen. */
const SCROLLBACK_BYTES = 512 * 1024

interface Builder {
  pty: IPty
  output: string
}

const builders = new Map<string, Builder>()

/** Builders the user stopped, so their exit isn't reported as an error. */
const stopping = new Set<string>()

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

/**
 * Attaches to the session's builder terminal, starting real Claude Code in its worktree if it
 * isn't running. The first start uses `--session-id` with the plan as the opening prompt; later
 * starts `--resume` the same conversation. Returns the output so far, to redraw the screen.
 */
export async function openBuilder(
  root: string,
  sessionId: string,
  cols: number,
  rows: number
): Promise<BuilderTerminalOpen> {
  const existing = builders.get(sessionId)
  if (existing) {
    existing.pty.resize(cols, rows)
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
    const repo = (await scanWorkspace(root)).repos.find((r) => r.name === session.repo)
    if (!repo) throw new Error(`${String(session.repo)} is not a repo in the work folder.`)
    cwd = repo.path
  } else {
    throw new Error('This session is still planning.')
  }

  // Dropped files are copied here; Claude Code may read this folder and nothing else outside cwd.
  // `--add-dir` takes several values, so the next option ends its list.
  const attachments = builderAttachmentDir(sessionId)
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
      ? ['--resume', session.builderSessionId]
      : ['--session-id', session.builderSessionId, await builderKickoff(root, session)])
  ]

  await ensureSpawnHelper()
  const pty = spawn(await findClaude(), args, {
    name: 'xterm-256color',
    cols: Math.max(20, cols | 0),
    rows: Math.max(5, rows | 0),
    cwd,
    env: {
      ...process.env,
      PATH: pathEnv(),
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      LUCA_HOOK_FILE: hookFile(sessionId)
    }
  })
  const builder: Builder = { pty, output: '' }
  builders.set(sessionId, builder)

  if (!resume) {
    await patchSession(root, sessionId, () => ({ builderStartedAt: new Date().toISOString() }))
  }

  pty.onData((data) => {
    builder.output = (builder.output + data).slice(-SCROLLBACK_BYTES)
    emit({ sessionId, kind: 'data', data })
  })
  pty.onExit(({ exitCode }) => {
    if (builders.get(sessionId) === builder) builders.delete(sessionId)
    const requested = stopping.delete(sessionId)
    emit({ sessionId, kind: 'exit', code: exitCode })
    if (!requested && exitCode !== 0) {
      void flagSession(root, sessionId, 'error', `Builder exited with code ${exitCode}`)
    }
  })

  return { output: '', running: true }
}

export function writeBuilder(sessionId: string, data: string): void {
  if (typeof data === 'string') builders.get(String(sessionId))?.pty.write(data)
}

export function resizeBuilder(sessionId: string, cols: number, rows: number): void {
  const builder = builders.get(String(sessionId))
  if (builder && cols > 0 && rows > 0) builder.pty.resize(cols | 0, rows | 0)
}

export function stopBuilder(sessionId: string): void {
  const builder = builders.get(String(sessionId))
  if (!builder) return
  stopping.add(String(sessionId))
  builder.pty.kill()
}

/** Stops the builder and resolves once its process has exited (or after `timeoutMs`). */
export function stopBuilderAndWait(sessionId: string, timeoutMs = 5000): Promise<void> {
  const builder = builders.get(String(sessionId))
  if (!builder) return Promise.resolve()
  return new Promise((done) => {
    const timer = setTimeout(() => {
      builder.pty.kill('SIGKILL')
      done()
    }, timeoutMs)
    builder.pty.onExit(() => {
      clearTimeout(timer)
      done()
    })
    stopping.add(String(sessionId))
    builder.pty.kill()
  })
}

export function stopAllBuilders(): void {
  for (const [sessionId, builder] of builders) {
    stopping.add(sessionId)
    builder.pty.kill()
  }
}

export function runningBuilders(): string[] {
  return [...builders.keys()]
}
