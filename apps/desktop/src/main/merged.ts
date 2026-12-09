import { git } from './build'
import { gh } from './github'
import { listSessions, patchSession, SESSION_BRANCH } from './sessions'
import { scanWorkspace } from './workspace'
import type { Session } from '../shared/types'

/** A session isn't asked about again within this long. */
const CHECK_INTERVAL_MS = 60_000
/** How many sessions are checked at once when checking them all. */
const CONCURRENCY = 3

const lastChecked = new Map<string, number>()
const inFlight = new Map<string, Promise<Session | null>>()

/**
 * Only moved sessions have a real branch and PR. A merged session stays merged, so it is never
 * checked again.
 */
function isCandidate(s: Session): boolean {
  return (
    s.phase === 'moved' &&
    !s.archivedAt &&
    !s.mergedAt &&
    Boolean(s.repo) &&
    !SESSION_BRANCH.test(s.branch)
  )
}

/**
 * Asks GitHub whether the session's PR into main is merged. GitHub's PR state is used rather than
 * git ancestry, because a squash merge doesn't leave the branch in main's history.
 */
async function check(root: string, session: Session): Promise<Session | null> {
  const repo = (await scanWorkspace(root)).repos.find((r) => r.name === session.repo)
  if (!repo) return null
  const { branch, prUrl } = session

  // Keeps the Changes panel accurate too. The branch may already be deleted on origin after the merge.
  await git(
    repo.path,
    'fetch',
    'origin',
    `+refs/heads/${branch}:refs/remotes/origin/${branch}`
  ).catch(() => undefined)

  try {
    let merged: { mergedAt: string; url: string } | null = null
    if (prUrl) {
      const pr = JSON.parse(
        await gh(repo.path, 'pr', 'view', prUrl, '--json', 'state,mergedAt')
      ) as {
        state?: string
        mergedAt?: string | null
      }
      if (pr.state === 'MERGED') {
        merged = { mergedAt: pr.mergedAt || new Date().toISOString(), url: prUrl }
      }
    } else {
      const list = JSON.parse(
        await gh(
          repo.path,
          'pr',
          'list',
          '--head',
          branch,
          '--state',
          'merged',
          '--json',
          'url,mergedAt',
          '--limit',
          '1'
        )
      ) as { url: string; mergedAt?: string | null }[]
      const found = list[0]
      if (found) merged = { mergedAt: found.mergedAt || new Date().toISOString(), url: found.url }
    }
    if (!merged) return null
    const { mergedAt, url } = merged
    return await patchSession(root, session.id, (current) => ({
      mergedAt: current.mergedAt ?? mergedAt,
      prUrl: current.prUrl ?? url
    }))
  } catch (err) {
    // gh missing, logged out or offline: a background check must never break the UI.
    console.warn(`Couldn't check whether ${branch} is merged:`, (err as Error).message)
    return null
  }
}

/** Checks one session, at most once a minute, sharing a check already running. */
function checkSessionMerged(root: string, session: Session): Promise<Session | null> {
  const running = inFlight.get(session.id)
  if (running) return running
  const last = lastChecked.get(session.id)
  if (last !== undefined && Date.now() - last < CHECK_INTERVAL_MS) return Promise.resolve(null)
  lastChecked.set(session.id, Date.now())

  const promise = check(root, session)
    .catch((err: Error) => {
      console.warn(`Couldn't check whether ${session.branch} is merged:`, err.message)
      return null
    })
    .finally(() => inFlight.delete(session.id))
  inFlight.set(session.id, promise)
  return promise
}

/**
 * Checks whether moved sessions' PRs were merged: one session, or every candidate. Returns the
 * sessions that just became merged.
 */
export async function checkMerged(root: string, sessionId?: string): Promise<Session[]> {
  const candidates = (await listSessions(root)).filter(
    (s) => isCandidate(s) && (sessionId === undefined || s.id === sessionId)
  )
  const results: Session[] = []
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < candidates.length) {
      const merged = await checkSessionMerged(root, candidates[next++])
      if (merged) results.push(merged)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, candidates.length) }, worker))
  return results
}
