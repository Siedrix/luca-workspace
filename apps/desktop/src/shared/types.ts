export interface AppSettings {
  /** Absolute path to the folder the app works in, or null before onboarding. */
  workspacePath: string | null
}

export interface GitRepo {
  name: string
  path: string
}

/** The local `docs` folder for personal notes in the root of the work folder. Not a git repo. */
export interface DocsFolder {
  name: string
  path: string
}

export interface WorkspaceScan {
  /** The `docs` folder, if the work folder has one. Never included in `repos`. */
  docs: DocsFolder | null
  repos: GitRepo[]
}

/** Name of the database file created in the root of the work folder. */
export const DB_FILENAME = '.workspace.json'
/** Bump when the shape of WorkspaceDb changes, and add a migration in main/db.ts. */
export const DB_VERSION = 1

/**
 * Contents of `.workspace.json`. Add new top-level collections here as features need them,
 * e.g. `repos: Record<string, RepoRecord>`.
 */
export interface WorkspaceDb {
  version: number
  createdAt: string
  updatedAt: string
  /** Sessions keyed by id. Missing in files written before sessions existed. */
  sessions?: Record<string, Session>
}

/**
 * The only thing that decides what a session's UI shows. It changes only through
 * `stepSessionPhase`, which checks the current phase first, so two windows can't both start
 * building the same plan. There is no way back to `planning`.
 */
export type SessionPhase = 'planning' | 'building' | 'moved'

export interface Session {
  id: string
  title: string
  /** Name of the repo folder in the work folder. */
  repo: string
  /** Absolute path of the repo the session belongs to. */
  repoPath: string
  phase: SessionPhase
  /** `session/<id8>` on create; renamed after a move to a branch. */
  branch: string
  /** Absolute folder of the session's git worktree, once it has one. Cleared on `moved`. */
  worktree: string | null
  /** The first `docs/roadmap/*.md` the planning chat wrote. Required to leave `planning`. */
  planPath: string | null
  /** Claude Code session id the builder runs under. Set by the phase step. */
  builderSessionId: string | null
  /** Soft delete. Archived sessions can't change phase. */
  archivedAt: string | null
  phaseChangedAt: string
  createdAt: string
  updatedAt: string
}

export interface CreateSessionInput {
  repoPath: string
  title?: string
}

export interface SessionPhaseStep {
  id: string
  from: SessionPhase
  to: SessionPhase
  builderSessionId?: string
}

export interface AppApi {
  getSettings: () => Promise<AppSettings>
  /** Opens the native folder picker. Resolves to the chosen path, or null if cancelled. */
  pickFolder: () => Promise<string | null>
  /** Validates the workspace folder, creates its `.workspace.json` if missing, and saves it. */
  setWorkspacePath: (path: string) => Promise<AppSettings>
  /** Finds the `docs` folder and the direct subfolders of `path` that contain a `.git` entry. */
  scanWorkspace: (path: string) => Promise<WorkspaceScan>
  /** Reads `.workspace.json` from the saved work folder, creating it if missing. */
  readWorkspaceDb: () => Promise<WorkspaceDb>
  /** Sessions in the saved work folder, newest first. */
  listSessions: () => Promise<Session[]>
  /** Creates a session in `planning` on a `session/<id8>` branch. */
  createSession: (input: CreateSessionInput) => Promise<Session>
  /**
   * Moves a session from `from` to `to` only if it is still in `from`. Rejects with a message
   * starting with `STALE:` when another window got there first; re-read and show its state.
   */
  stepSessionPhase: (step: SessionPhaseStep) => Promise<Session>
  /** Archives (`true`) or restores (`false`) a session. */
  setSessionArchived: (id: string, archived: boolean) => Promise<Session>
}
