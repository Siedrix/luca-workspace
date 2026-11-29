import { randomUUID } from 'crypto'
import { readWorkspaceDb, updateWorkspaceDb } from './db'
import { scanWorkspace } from './workspace'
import type { CreateSessionInput, Session, SessionPhase, SessionPhaseStep } from '../shared/types'

/** Prefix on the error thrown when a phase step loses a race. The renderer re-reads on it. */
export const STALE_PREFIX = 'STALE:'

export const SESSION_BRANCH = /^session\/[0-9a-f]{8}$/

interface StepRule {
  /** Fields the session must already have, or that the step must supply. */
  requires: ('planPath' | 'builderSessionId')[]
  /** Fields the step clears. */
  clears: 'worktree'[]
}

/**
 * Every allowed phase change. Anything not listed is refused, including any step back to
 * `planning`.
 */
const STEPS: Partial<Record<`${SessionPhase}>${SessionPhase}`, StepRule>> = {
  'planning>building': { requires: ['planPath', 'builderSessionId'], clears: [] },
  'planning>moved': { requires: ['planPath', 'builderSessionId'], clears: ['worktree'] },
  'building>moved': { requires: [], clears: ['worktree'] }
}

const PHASES: readonly SessionPhase[] = ['planning', 'building', 'moved']

function isPhase(value: unknown): value is SessionPhase {
  return typeof value === 'string' && (PHASES as readonly string[]).includes(value)
}

export async function listSessions(root: string): Promise<Session[]> {
  const db = await readWorkspaceDb(root)
  return Object.values(db.sessions ?? {}).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function createSession(root: string, input: CreateSessionInput): Promise<Session> {
  if (typeof input?.repoPath !== 'string') throw new Error('Choose a repository.')
  // Only repos found in the work folder can own a session.
  const { repos } = await scanWorkspace(root)
  const repo = repos.find((r) => r.path === input.repoPath)
  if (!repo) throw new Error('That repository is not in the work folder.')

  const id = randomUUID()
  const now = new Date().toISOString()
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const session: Session = {
    id,
    title: title || 'Untitled session',
    repo: repo.name,
    repoPath: repo.path,
    phase: 'planning',
    branch: `session/${id.slice(0, 8)}`,
    worktree: null,
    planPath: null,
    builderSessionId: null,
    archivedAt: null,
    phaseChangedAt: now,
    createdAt: now,
    updatedAt: now
  }
  await updateWorkspaceDb(root, (db) => ({
    ...db,
    sessions: { ...db.sessions, [id]: session }
  }))
  return session
}

/**
 * Conditional phase write. The check and the write run inside one queued read-modify-write,
 * so of two concurrent calls with the same `from`, exactly one succeeds.
 */
export async function stepSessionPhase(root: string, step: SessionPhaseStep): Promise<Session> {
  const { id, from, to } = step ?? ({} as SessionPhaseStep)
  if (typeof id !== 'string' || !isPhase(from) || !isPhase(to)) {
    throw new Error('Invalid phase step.')
  }
  const rule = STEPS[`${from}>${to}`]
  if (!rule) throw new Error(`A session can't go from ${from} to ${to}.`)

  let result: Session | undefined
  await updateWorkspaceDb(root, (db) => {
    const current = db.sessions?.[id]
    if (!current) throw new Error('Session not found.')
    // Archived and phase are checked in the same step as the write (review finding 2).
    if (current.archivedAt) throw new Error('This session is archived.')
    if (current.phase !== from) {
      throw new Error(`${STALE_PREFIX} This session is already ${current.phase}.`)
    }

    const now = new Date().toISOString()
    const next: Session = { ...current, phase: to, phaseChangedAt: now, updatedAt: now }
    if (typeof step.builderSessionId === 'string' && step.builderSessionId) {
      next.builderSessionId = step.builderSessionId
    }
    for (const field of rule.requires) {
      if (!next[field]) throw new Error(`The session needs a ${field} to go to ${to}.`)
    }
    for (const field of rule.clears) next[field] = null

    result = next
    return { ...db, sessions: { ...db.sessions, [id]: next } }
  })
  return result!
}

export async function setSessionArchived(
  root: string,
  id: string,
  archived: boolean
): Promise<Session> {
  if (typeof id !== 'string') throw new Error('Session not found.')
  let result: Session | undefined
  await updateWorkspaceDb(root, (db) => {
    const current = db.sessions?.[id]
    if (!current) throw new Error('Session not found.')
    const now = new Date().toISOString()
    const next: Session = { ...current, archivedAt: archived ? now : null, updatedAt: now }
    result = next
    return { ...db, sessions: { ...db.sessions, [id]: next } }
  })
  return result!
}
