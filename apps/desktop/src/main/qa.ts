import { execFile } from 'child_process'
import { rm } from 'fs/promises'
import { join } from 'path'
import { promisify } from 'util'
import { git, isSessionFolder, latestMain, sessionsRoot } from './build'
import { pathEnv, readPlan } from './planner'
import { getSession, patchSession, SESSION_BRANCH } from './sessions'
import { scanWorkspace } from './workspace'
import type { Session } from '../shared/types'

const run = promisify(execFile)

/** The environment branch QA deploys from (each repo's `ci-cd-qa.yml` runs on a push to it). */
const QA_BRANCH = 'qa'
/** GitHub refuses PR bodies over 65,536 characters. */
const MAX_BODY = 60_000

/** Sessions with a QA push in progress, so two clicks can't merge the same branch twice. */
const pushing = new Set<string>()

async function gh(cwd: string, ...args: string[]): Promise<string> {
  try {
    const { stdout } = await run('gh', args, {
      cwd,
      timeout: 60_000,
      env: { ...process.env, PATH: pathEnv() }
    })
    return stdout.trim()
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error('The GitHub CLI (gh) is not installed. Install it and run `gh auth login`.', {
        cause: err
      })
    }
    const stderr = (err as { stderr?: string }).stderr?.trim()
    throw new Error(stderr?.split('\n').pop() || (err as Error).message, { cause: err })
  }
}

/**
 * The branch's open pull request into `base`, or a new one. The weekly reset of `qa` re-merges
 * only branches with an open PR into main, so a branch must have one before it goes to QA.
 */
async function ensurePullRequest(
  root: string,
  repo: string,
  session: Session,
  base: string
): Promise<string> {
  const open = await gh(
    repo,
    'pr',
    'list',
    '--head',
    session.branch,
    '--base',
    base,
    '--state',
    'open',
    '--json',
    'url',
    '--jq',
    '.[0].url // ""'
  )
  if (open) return open

  const plan = session.planPath ? await readPlan(root, session.planPath).catch(() => null) : null
  const body = plan
    ? `Plan: \`${session.planPath}\`\n\n${plan.content}`.slice(0, MAX_BODY)
    : 'Built in a workspace session.'
  const created = await gh(
    repo,
    'pr',
    'create',
    '--head',
    session.branch,
    '--base',
    base,
    '--title',
    session.title,
    '--body',
    body
  )
  // `gh pr create` prints the new PR's URL on its last line.
  return created.split('\n').pop() ?? created
}

/** Files git left conflicted in `cwd`, for the error message. */
async function conflictedFiles(cwd: string): Promise<string[]> {
  const out = await git(cwd, 'diff', '--name-only', '--diff-filter=U').catch(() => '')
  return out ? out.split('\n') : []
}

/**
 * Merges `branch` into the latest `origin/qa` in a throwaway worktree and pushes it. Returns
 * false when `qa` moved on between the fetch and the push, so the caller can try again.
 */
async function mergeIntoQa(repo: string, worktree: string, branch: string): Promise<boolean> {
  await git(repo, 'fetch', 'origin', QA_BRANCH).catch(() => {
    throw new Error(`origin has no ${QA_BRANCH} branch.`)
  })
  await git(repo, 'worktree', 'add', '--detach', worktree, `origin/${QA_BRANCH}`)
  try {
    try {
      await git(
        worktree,
        'merge',
        '--no-ff',
        '--no-edit',
        '-m',
        `Merge branch '${branch}' into ${QA_BRANCH}`,
        branch
      )
    } catch (err) {
      const files = await conflictedFiles(worktree)
      await git(worktree, 'merge', '--abort').catch(() => undefined)
      if (files.length === 0) throw err
      throw new Error(
        `${branch} conflicts with ${QA_BRANCH} in ${files.join(', ')}. Nothing was pushed to ${QA_BRANCH}; resolve it by hand.`,
        { cause: err }
      )
    }
    try {
      // Never forced: if someone pushed to qa meanwhile, this is rejected and we merge again.
      await git(worktree, 'push', 'origin', `HEAD:refs/heads/${QA_BRANCH}`)
      return true
    } catch (err) {
      if (/rejected|fetch first|non-fast-forward/i.test((err as Error).message)) return false
      throw err
    }
  } finally {
    await git(repo, 'worktree', 'remove', '--force', worktree).catch(() =>
      rm(worktree, { recursive: true, force: true })
    )
    await git(repo, 'worktree', 'prune').catch(() => undefined)
  }
}

/**
 * Sends a moved session's branch to QA, the way the team's flow expects (PT-250): push the
 * feature branch, keep a PR into main open for it, merge it into `qa` and push `qa`, which
 * deploys. The repo checkout is never switched; the merge runs in a temporary worktree.
 */
export async function pushToQa(root: string, sessionId: string): Promise<Session> {
  if (pushing.has(sessionId)) throw new Error('This session is already being pushed to QA.')
  pushing.add(sessionId)
  try {
    const session = await getSession(root, sessionId)
    if (!session) throw new Error('Session not found.')
    if (session.archivedAt) throw new Error('This session is archived.')
    if (session.phase !== 'moved') throw new Error('Move the session to a branch first.')
    const branch = session.branch
    if (!branch || SESSION_BRANCH.test(branch)) throw new Error('This session has no branch yet.')
    const repo = (await scanWorkspace(root)).repos.find((r) => r.name === session.repo)
    if (!repo) throw new Error(`${String(session.repo)} is not a repo in the work folder.`)

    await git(repo.path, 'check-ref-format', '--branch', branch)
    const commit = await git(
      repo.path,
      'rev-parse',
      '--verify',
      '--quiet',
      `refs/heads/${branch}`
    ).catch(() => {
      throw new Error(`${repo.name} has no branch called ${branch}.`)
    })
    if (!(await git(repo.path, 'remote')).split('\n').includes('origin')) {
      throw new Error(`${repo.name} has no origin remote.`)
    }
    // Uncommitted work would silently stay behind; say so instead.
    const current = await git(repo.path, 'branch', '--show-current').catch(() => '')
    if (current === branch && (await git(repo.path, 'status', '--porcelain'))) {
      throw new Error(`${branch} has uncommitted changes. Commit them first, then push to QA.`)
    }

    // 1. The feature branch, never forced.
    await git(repo.path, 'push', '--set-upstream', 'origin', branch).catch((err: Error) => {
      if (/rejected|fetch first|non-fast-forward/i.test(err.message)) {
        throw new Error(`origin/${branch} has commits this branch doesn't. Pull them first.`, {
          cause: err
        })
      }
      throw err
    })

    // 2. The PR into main, before qa: without one, the weekly reset drops the branch from qa.
    const base = (await latestMain(repo.path)).replace(/^origin\//, '')
    const prUrl = await ensurePullRequest(root, repo.path, session, base)
    await patchSession(root, sessionId, () => ({ prUrl }))

    // 3. Merge into qa and push it; retry once if qa moved on meanwhile.
    const worktree = join(sessionsRoot(), repo.name, `qa-${session.id.slice(0, 8)}`)
    if (!isSessionFolder(worktree)) throw new Error('Invalid worktree folder.')
    await git(repo.path, 'worktree', 'remove', '--force', worktree).catch(() => undefined)
    await rm(worktree, { recursive: true, force: true })
    let pushed = await mergeIntoQa(repo.path, worktree, branch)
    if (!pushed) pushed = await mergeIntoQa(repo.path, worktree, branch)
    if (!pushed) throw new Error(`${QA_BRANCH} keeps changing on origin. Try again in a minute.`)

    return await patchSession(root, sessionId, () => ({
      qaPushedAt: new Date().toISOString(),
      qaCommit: commit
    }))
  } finally {
    pushing.delete(sessionId)
  }
}
