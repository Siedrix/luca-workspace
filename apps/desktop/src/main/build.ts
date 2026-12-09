import { execFile } from 'child_process'
import { randomUUID } from 'crypto'
import { mkdir, rm } from 'fs/promises'
import { join, relative, resolve, sep, isAbsolute } from 'path'
import { promisify } from 'util'
import { app } from 'electron'
import { pathEnv, readPlan } from './planner'
import { getSession, SESSION_BRANCH, stepSessionPhase } from './sessions'
import { scanWorkspace } from './workspace'
import { sessionKind } from '../shared/types'
import type { Session, StartBuildInput } from '../shared/types'

const run = promisify(execFile)

/**
 * Worktrees live under the app's own data folder (`<root>/<repo>/<id8>`), outside the work
 * folder, so the planner's searches and the repo scan never mistake one for a repo.
 */
export function sessionsRoot(): string {
  return join(app.getPath('userData'), 'sessions')
}

/** True only for a folder strictly inside the sessions root. Checked before git or a terminal touches it. */
export function isSessionFolder(path: unknown): path is string {
  if (typeof path !== 'string' || !path) return false
  const rel = relative(sessionsRoot(), resolve(path))
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel) && rel.split(sep).length === 2
}

/** Fetching and pushing can be slow on a big repo; everything else should be quick. */
const GIT_TIMEOUT_MS = 20_000
const FETCH_TIMEOUT_MS = 120_000

export async function git(cwd: string, ...args: string[]): Promise<string> {
  try {
    const { stdout } = await run('git', ['-c', 'gc.auto=0', ...args], {
      cwd,
      maxBuffer: 10 * 1024 * 1024,
      timeout: args[0] === 'fetch' || args[0] === 'push' ? FETCH_TIMEOUT_MS : GIT_TIMEOUT_MS,
      // Credential helpers (e.g. `gh auth git-credential`) live outside Finder's PATH.
      env: { ...process.env, PATH: pathEnv() }
    })
    return stdout.trim()
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr?.trim()
    throw new Error(stderr?.split('\n').pop() || (err as Error).message, { cause: err })
  }
}

/**
 * The latest main of `repo`: fetches origin and returns `origin/<default branch>`. Falls back to
 * a local `main`/`master` when the repo has no origin. With `fetch` false it reads the refs as
 * they are, which is quick enough to poll.
 */
export async function latestMain(repo: string, fetch = true): Promise<string> {
  const remotes = (await git(repo, 'remote')).split('\n')
  if (remotes.includes('origin')) {
    if (fetch) await git(repo, 'fetch', 'origin', '--prune')
    // origin/HEAD names the default branch, if the clone recorded it.
    const head = await git(repo, 'symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD').catch(
      () => ''
    )
    if (head) return head.replace('refs/remotes/', '')
    for (const name of ['main', 'master']) {
      const ok = await git(repo, 'rev-parse', '--verify', '--quiet', `origin/${name}`).catch(
        () => ''
      )
      if (ok) return `origin/${name}`
    }
  }
  for (const name of ['main', 'master']) {
    const ok = await git(repo, 'rev-parse', '--verify', '--quiet', name).catch(() => '')
    if (ok) return name
  }
  throw new Error(`Couldn't find a main branch in ${repo}.`)
}

/**
 * Starts building: creates a worktree of the picked repo on the session branch, cut from the
 * latest main, then moves the session to `building` with a fresh builder Claude Code session id.
 */
export async function startBuild(root: string, input: StartBuildInput): Promise<Session> {
  const { sessionId, repo } = input ?? ({} as StartBuildInput)
  const session = await getSession(root, String(sessionId))
  if (!session) throw new Error('Session not found.')
  if (session.archivedAt) throw new Error('This session is archived.')
  if (sessionKind(session) === 'research') throw new Error("Research sessions don't build.")
  if (session.phase !== 'planning') throw new Error(`This session is already ${session.phase}.`)
  if (!session.planPath) throw new Error('This session has no plan yet.')
  if (!SESSION_BRANCH.test(session.branch)) throw new Error('This session has an invalid branch.')

  // Only a repo the scan lists, so `repo` can never point outside the work folder.
  const target = (await scanWorkspace(root)).repos.find((r) => r.name === repo)
  if (!target) throw new Error(`${String(repo)} is not a repo in the work folder.`)

  const base = await latestMain(target.path)
  const worktree = join(sessionsRoot(), target.name, session.id.slice(0, 8))
  if (!isSessionFolder(worktree)) throw new Error('Invalid worktree folder.')
  await mkdir(join(sessionsRoot(), target.name), { recursive: true })
  await git(target.path, 'worktree', 'add', '--no-track', '-b', session.branch, worktree, base)

  try {
    return await stepSessionPhase(
      root,
      { id: session.id, from: 'planning', to: 'building', builderSessionId: randomUUID() },
      { worktree, repo: target.name }
    )
  } catch (err) {
    // Another window won, or the step was refused: undo the worktree and branch.
    await git(target.path, 'worktree', 'remove', '--force', worktree).catch(() =>
      rm(worktree, { recursive: true, force: true })
    )
    await git(target.path, 'branch', '-D', session.branch).catch(() => undefined)
    throw err
  }
}

/** How the worktree's dependency install went, when one ran before the builder started. */
export interface SetupResult {
  label: string
  ok: boolean
  code?: number
}

/**
 * The first message the builder gets: the whole plan, so it doesn't need to read outside its
 * worktree, plus how the dependency install went when one ran.
 */
export async function builderKickoff(
  root: string,
  session: Session,
  setup?: SetupResult
): Promise<string> {
  const plan = session.planPath ? await readPlan(root, session.planPath) : null
  const setupLine = !setup
    ? []
    : setup.ok
      ? [
          `Dependencies are already installed (\`${setup.label}\` ran in this worktree), so you can run the repo's checks directly.`
        ]
      : [
          `Installing dependencies with \`${setup.label}\` failed (${setup.code === undefined ? 'it could not start' : `exit ${setup.code}`}). Look at why before relying on typecheck, lint or tests.`
        ]
  return [
    `Implement this plan in the ${session.repo} repo. You are in a git worktree on the branch ${session.branch}, cut from the latest main.`,
    ...setupLine,
    'Commit your work on this branch as you go with clear messages. Do not push or open a pull request.',
    '',
    `Plan (${session.planPath}):`,
    '',
    plan?.content ?? '(The plan could not be read.)'
  ].join('\n')
}
