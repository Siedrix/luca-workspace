import { cp, mkdir, stat } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import { git, isSessionFolder } from './build'
import { getSession, listSessions, SESSION_BRANCH, stepSessionPhase } from './sessions'
import { runningBuilders, stopBuilderAndWait } from './terminal'
import { scanWorkspace } from './workspace'
import type { MoveToBranchInput, Session } from '../shared/types'

/**
 * Sessions with a move in progress. Every window talks to this one main process, so this claim
 * keeps two clicks from moving the same session at once (instead of a transient `moving` phase).
 */
const moving = new Set<string>()

/** Claude Code keeps a project's transcripts in a folder named after its path, with every non-alphanumeric character as `-`. */
function transcriptsDir(cwd: string): string {
  return join(homedir(), '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/**
 * Another moved session whose builder is running in the same repo checkout. A repo has one
 * checkout, so while that Claude runs nothing else may change its branch.
 */
async function repoHolder(root: string, session: Session): Promise<Session | null> {
  const running = new Set(runningBuilders())
  const sessions = await listSessions(root)
  return (
    sessions.find(
      (s) =>
        s.id !== session.id &&
        !s.archivedAt &&
        s.phase === 'moved' &&
        s.repo === session.repo &&
        running.has(s.id)
    ) ?? null
  )
}

function holderError(holder: Session, repo: string): Error {
  return new Error(`${holder.title} is running Claude Code in ${repo}. Stop it first.`)
}

/** Copies the builder's transcript next to the repo's, so `claude --resume <id>` works there. */
async function copyTranscript(from: string, to: string, builderSessionId: string): Promise<void> {
  const source = transcriptsDir(from)
  const target = transcriptsDir(to)
  await mkdir(target, { recursive: true })
  for (const name of [`${builderSessionId}.jsonl`, builderSessionId]) {
    if (await exists(join(source, name))) {
      await cp(join(source, name), join(target, name), { recursive: true, force: false })
    }
  }
}

/**
 * Hands a building session to a human: the session branch moves into the repo checkout as
 * `branch`, carrying the worktree's uncommitted files and the builder's transcript, then the
 * worktree is removed and the session steps to `moved`. The builder resumes in the repo.
 */
export async function moveToBranch(root: string, input: MoveToBranchInput): Promise<Session> {
  const sessionId = String(input?.sessionId)
  const branch = typeof input?.branch === 'string' ? input.branch.trim() : ''
  if (moving.has(sessionId)) throw new Error('This session is already moving.')
  moving.add(sessionId)
  try {
    const session = await getSession(root, sessionId)
    if (!session) throw new Error('Session not found.')
    if (session.archivedAt) throw new Error('This session is archived.')
    if (session.phase !== 'building') throw new Error(`This session is already ${session.phase}.`)
    if (!SESSION_BRANCH.test(session.branch)) throw new Error('This session has an invalid branch.')
    if (!isSessionFolder(session.worktree)) throw new Error('This session has no worktree.')
    const worktree = session.worktree
    const repo = (await scanWorkspace(root)).repos.find((r) => r.name === session.repo)
    if (!repo) throw new Error(`${String(session.repo)} is not a repo in the work folder.`)

    // Checks first, so a refused move changes nothing.
    if (!branch || SESSION_BRANCH.test(branch)) throw new Error('Choose a branch name.')
    await git(repo.path, 'check-ref-format', '--branch', branch).catch(() => {
      throw new Error(`${branch} is not a valid branch name.`)
    })
    const taken = await git(repo.path, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)
      .then(() => true)
      .catch(() => false)
    if (taken) throw new Error(`${repo.name} already has a branch called ${branch}.`)
    if (await git(repo.path, 'status', '--porcelain')) {
      throw new Error(`${repo.name} has uncommitted changes. Commit or stash them first.`)
    }
    // Checking out the new branch would pull the files out from under another session's Claude.
    const holder = await repoHolder(root, session)
    if (holder) throw holderError(holder, repo.name)

    // The builder must not write while its files move.
    await stopBuilderAndWait(sessionId)

    // Uncommitted work travels as a stash; stashes are shared by all worktrees of a repo.
    const dirty = Boolean(await git(worktree, 'status', '--porcelain'))
    if (dirty) {
      await git(worktree, 'stash', 'push', '--include-untracked', '-m', `move ${session.branch}`)
    }
    try {
      // A branch can only be checked out in one place, so the worktree goes first.
      await git(repo.path, 'worktree', 'remove', worktree)
    } catch (err) {
      if (dirty) await git(worktree, 'stash', 'pop').catch(() => undefined)
      throw err
    }

    await git(repo.path, 'branch', '-m', session.branch, branch)
    await git(repo.path, 'checkout', branch)
    let popError: string | null = null
    if (dirty) {
      await git(repo.path, 'stash', 'pop').catch((err: Error) => {
        popError = err.message
      })
    }

    if (session.builderSessionId) {
      // Without the transcript, Resume would start a new conversation; the move itself is done.
      await copyTranscript(worktree, repo.path, session.builderSessionId).catch(() => undefined)
    }

    // The git side is done, so the record follows even if the files didn't come back cleanly.
    const moved = await stepSessionPhase(
      root,
      { id: sessionId, from: 'building', to: 'moved' },
      { branch }
    )
    if (popError) {
      throw new Error(
        `Moved to ${branch}, but the uncommitted files couldn't be restored (${popError}). They are in the top entry of git stash list.`
      )
    }
    return moved
  } finally {
    moving.delete(sessionId)
  }
}

/**
 * Puts the repo checkout back on a moved session's branch, so its builder can run there. Refused
 * when the checkout has uncommitted changes, when another moved session's builder is running in
 * the repo, or when the branch is gone. A no-op when the checkout is already on the branch.
 */
export async function checkoutSessionBranch(root: string, sessionId: string): Promise<Session> {
  if (moving.has(sessionId)) throw new Error('This session is already moving.')
  moving.add(sessionId)
  try {
    const session = await getSession(root, sessionId)
    if (!session) throw new Error('Session not found.')
    if (session.archivedAt) throw new Error('This session is archived.')
    if (session.phase !== 'moved') throw new Error('This session has not been moved to a branch.')
    const repo = (await scanWorkspace(root)).repos.find((r) => r.name === session.repo)
    if (!repo) throw new Error(`${String(session.repo)} is not a repo in the work folder.`)
    const branch = session.branch

    // Checks first, so a refused checkout changes nothing.
    const current = await git(repo.path, 'branch', '--show-current')
    if (current === branch) return session
    const holder = await repoHolder(root, session)
    if (holder) throw holderError(holder, repo.name)
    if (await git(repo.path, 'status', '--porcelain')) {
      throw new Error(`${repo.name} has uncommitted changes. Commit or stash them first.`)
    }
    const hasRef = (ref: string): Promise<boolean> =>
      git(repo.path, 'rev-parse', '--verify', '--quiet', ref)
        .then(() => true)
        .catch(() => false)
    if (
      !(await hasRef(`refs/heads/${branch}`)) &&
      !(await hasRef(`refs/remotes/origin/${branch}`))
    ) {
      throw new Error(`${branch} no longer exists in ${repo.name} (deleted after merge?).`)
    }

    // A builder of this session can't still be running off branch, but make sure.
    await stopBuilderAndWait(sessionId)
    // With only origin's branch, git creates a local branch tracking it.
    await git(repo.path, 'checkout', branch)

    const updated = await getSession(root, sessionId)
    if (!updated) throw new Error('Session not found.')
    return updated
  } finally {
    moving.delete(sessionId)
  }
}
