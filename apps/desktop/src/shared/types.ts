export interface AppSettings {
  /** Absolute path to the folder the app works in, or null before onboarding. */
  workspacePath: string | null
}

export interface GitRepo {
  name: string
  path: string
  /** The branch checked out in the repo folder, `detached @ <sha>`, or null if unreadable. */
  branch: string | null
}

/**
 * Repos with no dev/QA environments (the `workspace` repo is this app itself), so their sessions
 * never offer "Push to dev" or "Push to QA". Matched case-insensitively.
 */
const NO_ENV_REPOS = ['workspace']

/** True when a repo deploys from `dev`/`qa` branches and can be pushed to them. */
export function repoHasEnvs(repo: string | null | undefined): boolean {
  return !!repo && !NO_ENV_REPOS.includes(repo.toLowerCase())
}

/** A repo in the luca-edu GitHub org. */
export interface RemoteRepo {
  name: string
  description: string | null
  isPrivate: boolean
  url: string
}

export interface WorkspaceScan {
  /** Git repos at the top level. The `docs` folder is never included; it has its own section. */
  repos: GitRepo[]
}

/** A file or folder inside the work folder's `docs/`. `path` is relative to `docs/`, `/`-separated. */
export type DocsNode =
  | { kind: 'folder'; name: string; path: string; children: DocsNode[] }
  | { kind: 'file'; name: string; path: string; size: number; modifiedAt: number }

export interface DocsTree {
  /** Absolute path of the docs folder. */
  root: string
  children: DocsNode[]
}

/** A doc read for preview; the kind picks how the renderer shows it. */
export type DocContent =
  | { kind: 'markdown'; path: string; modifiedAt: number; text: string }
  | { kind: 'text'; path: string; modifiedAt: number; text: string; language: string | null }
  /** Unsanitized HTML from mammoth; the renderer must sanitize it before inserting. */
  | { kind: 'docx'; path: string; modifiedAt: number; html: string }
  | { kind: 'image'; path: string; modifiedAt: number; dataUrl: string }
  /** Shown from `docUrl(path)` (the `luca-doc:` protocol). */
  | { kind: 'pdf'; path: string; modifiedAt: number }
  | { kind: 'unsupported'; path: string; modifiedAt: number; size: number }
  | { kind: 'too-large'; path: string; modifiedAt: number; size: number }

/** Custom protocol serving files inside `docs/`, e.g. `luca-doc://docs/plans/x.pdf`. */
export const DOC_PROTOCOL = 'luca-doc'

/** The `luca-doc:` URL for a path relative to `docs/`. */
export function docUrl(path: string): string {
  return `${DOC_PROTOCOL}://docs/${path.split('/').map(encodeURIComponent).join('/')}`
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

/**
 * What a session is for. `code` plans a change and builds it; `research` writes Markdown reports
 * under docs/ and never builds. Missing on older records, which are all `code`.
 */
export type SessionKind = 'code' | 'research'

/** A session's kind, treating a missing value as `code`. */
export function sessionKind(session: Pick<Session, 'kind'>): SessionKind {
  return session.kind ?? 'code'
}

export interface Session {
  id: string
  title: string
  /** Missing means `code`; use `sessionKind()`. */
  kind?: SessionKind
  /** Research sessions stay in `planning` for their whole life. */
  phase: SessionPhase
  /** `session/<id8>` on create; renamed after a move to a branch. */
  branch: string
  /** Absolute folder of the session's git worktree, once it has one. Cleared on `moved`. */
  worktree: string | null
  /**
   * Name of the repo (a folder in the work folder) the session builds in. Set when building
   * starts. One repo for now; a plan that spans several repos will need a list here.
   */
  repo?: string | null
  /** The first `docs/plans/*.md` the planner wrote, relative to the work folder. Required to leave `planning`. */
  planPath: string | null
  /**
   * Research only: the documents written, relative to the work folder, in the order they were
   * first written. `docPaths[0]` is the main report and sets the title.
   */
  docPaths?: string[]
  /** Coding sessions started from a research report: the research session's id. */
  researchId?: string | null
  /**
   * When the planner's Claude Code conversation (id = the session id) was first started, so later
   * turns use `--resume`. Missing on records written before the planner existed.
   */
  plannerStartedAt?: string | null
  /** Claude Code session id the builder runs under. Set by the phase step. */
  builderSessionId: string | null
  /** When the builder terminal first started, so later opens use `--resume`. */
  builderStartedAt?: string | null
  /** The session branch's pull request into main, once one was opened or found. */
  prUrl?: string | null
  /** Last time the branch was merged into `qa` and pushed (which deploys QA). */
  qaPushedAt?: string | null
  /** The branch commit that push carried to `qa`. */
  qaCommit?: string | null
  /** Last time the branch was merged into `dev` and pushed (which deploys dev). */
  devPushedAt?: string | null
  /** The branch commit that push carried to `dev`. */
  devCommit?: string | null
  /** When the session's PR into main was merged on GitHub; set once, never cleared. */
  mergedAt?: string | null
  /** Soft delete. Archived sessions can't change phase. */
  archivedAt: string | null
  phaseChangedAt: string
  createdAt: string
  updatedAt: string
}

/** Sessions run on the whole work folder, so creating one only needs an optional title. */
export interface CreateSessionInput {
  title?: string
  /** Defaults to `code`. */
  kind?: SessionKind
  /** A research session this coding session is based on. Kept only if it exists. */
  researchId?: string
}

/** Environment branches a session can be pushed to; a push to one deploys it. */
export type EnvBranch = 'dev' | 'qa'

/** A commit on a session branch that main doesn't have. */
export interface BranchCommit {
  sha: string
  subject: string
  author: string
  /** ISO date the commit was made. */
  date: string
  /** Whether `origin/<branch>` already has it. */
  pushed: boolean
}

/** A file with uncommitted changes, as `git status --porcelain` reports it. */
export interface ChangedFile {
  path: string
  /** The two-letter porcelain code, e.g. ` M`, `A `, `??`. */
  code: string
}

/** What a session branch holds locally and what origin already has, for the Changes panel. */
export interface BranchStatus {
  branch: string
  /** The main ref the commits are counted from, e.g. `origin/main`. */
  base: string | null
  /**
   * Whether the branch is checked out where its files can be read: the session worktree while
   * building, the repo checkout once moved. When false, `files` is empty because it's unknown.
   */
  checkedOut: boolean
  /**
   * Moved sessions: the branch the repo checkout is on, null for a detached HEAD. Null while
   * building (the worktree is always on the session branch).
   */
  checkoutBranch: string | null
  /** The folder `files` comes from. */
  cwd: string | null
  /** Whether origin has this branch at all. */
  onOrigin: boolean
  /** Commits on the branch origin doesn't have, and commits origin has that the branch doesn't. */
  ahead: number
  behind: number
  /** Newest first, at most 200. */
  commits: BranchCommit[]
  files: ChangedFile[]
  /** The branch tip. */
  head: string | null
}

/** Leaves `planning`: a worktree of `repo` is created on the session branch and the builder starts. */
export interface StartBuildInput {
  sessionId: string
  /** Repo folder name, as listed by `scanWorkspace`. */
  repo: string
}

/** Hands a building session to a human: its branch moves into the repo checkout under a real name. */
export interface MoveToBranchInput {
  sessionId: string
  /** The new branch name, e.g. `feat/video-icon`. */
  branch: string
}

export interface SessionPhaseStep {
  id: string
  from: SessionPhase
  to: SessionPhase
  builderSessionId?: string
}

/**
 * Which agent a session is running: the planning chat, the builder terminal, or the research chat.
 */
export type AgentKind = 'planning' | 'building' | 'research'

/**
 * Why a session wants the user: `question` and `permission` mean it is waiting on them, `done`
 * that a turn finished normally, `error` that it stopped on its own with an error.
 */
export type AttentionReason = 'question' | 'permission' | 'done' | 'error'

/** A session that needs a look. A newer event for the same session replaces the older one. */
export interface Attention {
  sessionId: string
  kind: AgentKind
  reason: AttentionReason
  /** Short text for the notification body, e.g. the error or the permission message. */
  detail?: string
  /** ISO time of the event. */
  at: string
}

/** Sent when a notification is clicked, to open its session. */
export interface AttentionOpen {
  sessionId: string
  kind: AgentKind
}

/**
 * Streamed from the session's Claude Code process (the planner while planning, the builder
 * while building) to the renderer, tagged with its session.
 */
export type PlannerEvent =
  /** `id` is stable per block, so the chat can skip a block it already has. */
  | { sessionId: string; kind: 'text'; id: string; text: string }
  | { sessionId: string; kind: 'activity'; text: string }
  /** A shell command the planner ran; kept in the chat for review. */
  | { sessionId: string; kind: 'command'; id: string; text: string }
  /** The agent wrote or edited a plan or research document; shown as an artifact. */
  | { sessionId: string; kind: 'plan'; id: string; path: string; action: 'wrote' | 'updated' }
  | {
      sessionId: string
      kind: 'done'
      error: string | null
      planPath: string | null
      /** The user pressed Stop; not an error. */
      stopped: boolean
    }

/** Streamed from a session's builder terminal (real Claude Code in a pty). */
export type BuilderTerminalEvent =
  | { sessionId: string; kind: 'data'; data: string }
  | { sessionId: string; kind: 'exit'; code: number }

export interface BuilderTerminalOpen {
  /** Output so far, to redraw the screen when a view attaches again. */
  output: string
  running: boolean
}

/** Whether a Linear API key is stored, and whose it is. */
export type LinearStatus =
  | { connected: false }
  | {
      connected: true
      /** `env` when the key comes from LINEAR_API_KEY (e.g. apps/desktop/.env), so it can't be disconnected here. */
      source: 'env' | 'keychain'
      user: string
      email: string
      organization: string
      urlKey: string
    }

export interface LinearTeam {
  id: string
  name: string
  key: string
  color: string | null
  icon: string | null
}

export type LinearInitiativeStatus = 'Proposed' | 'Planned' | 'Active' | 'Completed' | 'Canceled'

export interface LinearUser {
  id: string
  name: string
  displayName: string
  avatarUrl: string | null
}

/** One row of the Linear home: an initiative with its project counts. */
export interface LinearInitiative {
  id: string
  name: string
  description: string | null
  icon: string | null
  color: string | null
  url: string
  status: LinearInitiativeStatus
  /** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority: number
  health: 'onTrack' | 'atRisk' | 'offTrack' | null
  /** `YYYY-MM-DD`, or a coarser form such as `2026-Q4`. */
  targetDate: string | null
  owner: LinearUser | null
  leadTeam: LinearTeam | null
  /** Projects not canceled. */
  projectCount: number
  completedProjectCount: number
  /** Projects in a started state. */
  activeProjectCount: number
}

export type LinearHealth = 'onTrack' | 'atRisk' | 'offTrack'

/** A project as listed under an initiative. */
export interface LinearProject {
  id: string
  name: string
  /** One-line summary. The long description is `content` on the detail. */
  description: string | null
  icon: string | null
  color: string | null
  url: string
  /** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority: number
  health: LinearHealth | null
  /** 0 to 1. */
  progress: number
  startDate: string | null
  targetDate: string | null
  /** `type` is backlog, planned, started, paused, completed or canceled; `name` is the team's label. */
  status: { name: string; type: string; color: string } | null
  lead: LinearUser | null
}

export interface LinearInitiativeDetail extends LinearInitiative {
  /** The initiative's long description, as markdown. */
  content: string | null
  projects: LinearProject[]
}

/** An issue as listed on a project page. */
export interface LinearProjectIssue {
  id: string
  identifier: string
  title: string
  url: string
  /** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority: number
  updatedAt: string
  /** `type` is triage, backlog, unstarted, started, completed or canceled. */
  state: { name: string; type: string; color: string; position: number }
  assignee: LinearUser | null
  team: LinearTeam | null
}

export interface LinearProjectDetail extends LinearProject {
  /** The project's long description, as markdown. */
  content: string | null
  teams: LinearTeam[]
  initiatives: { id: string; name: string }[]
  milestones: { id: string; name: string; targetDate: string | null; progress: number }[]
  lastUpdate: {
    body: string
    health: LinearHealth | null
    createdAt: string
    author: string | null
  } | null
  /** Sorted by state (started first), then state position, priority and recency. */
  issues: LinearProjectIssue[]
  /** True when the project has more issues than were fetched. */
  issuesTruncated: boolean
}

export interface LinearInitiativesQuery {
  leadTeamId?: string | null
  /** Empty or missing means every status. */
  statuses?: LinearInitiativeStatus[] | null
}

/** A GitHub account, as picked for a team member. */
export interface GitHubUser {
  login: string
  name: string | null
  avatarUrl: string | null
}

/** The Linear account linked to a team member. */
export interface TeamLinearUser {
  id: string
  name: string
  displayName: string
  email: string
  avatarUrl: string | null
}

export interface TeamMember {
  id: string
  /** Full name. */
  name: string
  /** What the app shows; falls back to the full name. Missing in members saved before nicknames. */
  nickname?: string | null
  /** What they do on the team, e.g. "Backend". Missing in members saved before roles existed. */
  role?: string | null
  linear: TeamLinearUser | null
  github: GitHubUser | null
  createdAt: string
  updatedAt: string
}

/** `data/team.json` in the work folder. */
export interface TeamRoster {
  version: number
  updatedAt: string
  members: TeamMember[]
}

export interface TeamMemberInput {
  name: string
  nickname: string | null
  role: string | null
  linear: TeamLinearUser | null
  github: GitHubUser | null
}

/** An in-progress Linear issue assigned to a member. */
export interface TeamLinearIssue {
  id: string
  identifier: string
  title: string
  url: string
  priority: number
  updatedAt: string
  /** When it was completed; null while in progress. Missing in older snapshots. */
  completedAt?: string | null
  /** `type` is `started` or `completed`; missing in older snapshots, which only held `started`. */
  state: { name: string; color: string; type?: string }
  team: LinearTeam | null
  /** `url`, `icon` and `color` are missing in snapshots saved before projects were shown. */
  project: {
    id: string
    name: string
    url?: string
    icon?: string | null
    color?: string | null
    /** Linear's project status and progress (0 to 1). Missing in older snapshots. */
    status?: { name: string; type: string; color: string } | null
    progress?: number
    /**
     * The Active initiative (JTBD) led by the team that holds this project; null for a KTLO
     * project outside any. Missing in snapshots saved before issues were grouped by initiative.
     */
    initiative?: TeamIssueInitiative | null
  } | null
}

/** A project the member leads or is a member of. */
export type TeamMemberProject = NonNullable<TeamLinearIssue['project']> & {
  role: 'lead' | 'member'
}

export interface TeamIssueInitiative {
  id: string
  name: string
  url: string
  icon: string | null
  color: string | null
}

/** A PR merged into `main` by a member. */
export interface TeamMergedPr {
  number: number
  title: string
  url: string
  /** `owner/name`. */
  repository: string
  /** The merge time (search results give `closedAt`, which is the merge time for merged PRs). */
  mergedAt: string
}

/** `data/team/<memberId>.json`: the last fetched activity for one member. */
/**
 * Bump when a refresh starts saving new fields, so older snapshots are refreshed on select even
 * when they're recent. 2: project status, progress and initiative. 3: the member's projects. 4: also
 * backlog and paused projects.
 */
export const TEAM_ACTIVITY_FIELDS = 4

export interface TeamMemberActivity {
  version: number
  /** Which fields the snapshot was saved with (TEAM_ACTIVITY_FIELDS); missing means 1. */
  fields?: number
  memberId: string
  refreshedAt: string
  linear: {
    fetchedAt: string
    error: string | null
    issues: TeamLinearIssue[]
    /** Projects they lead or are a member of, shown even with no issues. Missing before fields 3. */
    projects?: TeamMemberProject[]
  }
  github: { fetchedAt: string; error: string | null; since: string; merged: TeamMergedPr[] }
}

export interface AppApi {
  getSettings: () => Promise<AppSettings>
  /** Opens the native folder picker. Resolves to the chosen path, or null if cancelled. */
  pickFolder: () => Promise<string | null>
  /** Validates the workspace folder, creates its `.workspace.json` if missing, and saves it. */
  setWorkspacePath: (path: string) => Promise<AppSettings>
  /** Finds the direct subfolders of `path` (except `docs`) that contain a `.git` entry. */
  scanWorkspace: (path: string) => Promise<WorkspaceScan>
  /** Non-archived luca-edu repos with no folder in the work folder. */
  listMissingOrgRepos: () => Promise<RemoteRepo[]>
  /** Clones one luca-edu repo into the work folder. */
  cloneOrgRepo: (name: string) => Promise<GitRepo>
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
  /**
   * Creates a worktree of the chosen repo on the session branch, moves the session to
   * `building` and starts the builder on the plan. Replies arrive through `onPlannerEvent`.
   */
  startBuild: (input: StartBuildInput) => Promise<Session>
  /**
   * Moves a building session's branch into the repo checkout as `branch`, with its uncommitted
   * files and Claude Code transcript, removes the worktree and steps to `moved`. The repo
   * checkout must be clean; it ends up on the new branch.
   */
  moveToBranch: (input: MoveToBranchInput) => Promise<Session>
  /**
   * A branch name for moving the session, chosen by Haiku from its title and plan (e.g.
   * `feat/builder-branch-gate`) and free in the repo. Null when Haiku couldn't name it.
   */
  suggestBranchName: (sessionId: string) => Promise<string | null>
  /**
   * Checks out a moved session's branch in its repo checkout, so its builder can run. Refused
   * when the checkout is dirty, another moved session's builder runs in the repo, or the branch
   * is gone.
   */
  checkoutSessionBranch: (sessionId: string) => Promise<Session>
  /**
   * The session branch's commits since main (each marked pushed or not), its uncommitted files
   * and how far it is from origin. `fetch` refreshes origin's refs first; without it this only
   * reads local refs, so it's cheap to poll.
   */
  branchStatus: (sessionId: string, fetch?: boolean) => Promise<BranchStatus>
  /** Pushes a moved session's branch and opens its pull request into main (or finds the open one). */
  openPullRequest: (sessionId: string) => Promise<Session>
  /**
   * Sends a moved session's branch to an environment: pushes it to origin, merges it into `env`
   * (`dev` or `qa`) and pushes that, which deploys it. No PR is opened. The repo checkout is not
   * touched; the merge happens in a temporary worktree.
   */
  pushToEnv: (sessionId: string, env: EnvBranch) => Promise<Session>
  /**
   * Fetches the branch and asks GitHub whether the PR is merged, for one session or every unmerged
   * moved session. Returns the sessions that just became merged.
   */
  checkMerged: (sessionId?: string) => Promise<Session[]>
  /**
   * The real path of a dropped `File` (Electron removed `File.path`). `''` for drops that aren't
   * files on disk, e.g. text dragged from a browser.
   */
  pathForFile: (file: File) => string
  /** Native file picker for chat attachments. Absolute paths; empty when cancelled. */
  pickAttachments: () => Promise<string[]>
  /**
   * Copies files into `docs/attachments/<sessionId>/` in the work folder. Returns their paths
   * relative to the work folder. Rejects folders, more than 20 files, or files over 50 MB.
   */
  saveAttachments: (sessionId: string, paths: string[]) => Promise<string[]>
  /**
   * Copies files for the builder into `docs/attachments/<sessionId>/` in the work folder (the
   * same folder as `saveAttachments`), the only folder outside its cwd that Claude Code is given
   * (`--add-dir`). Returns the copies' absolute paths. Same limits.
   */
  stageBuilderAttachments: (sessionId: string, paths: string[]) => Promise<string[]>
  /**
   * Sends a message to the session's agent: the planner while `planning`, the builder while
   * `building`. Replies arrive through `onPlannerEvent`.
   */
  sendPlannerMessage: (sessionId: string, text: string) => Promise<void>
  /** Stops the running planner turn, if any. */
  stopPlanner: (sessionId: string) => Promise<void>
  /** Session ids with a planner turn running right now. */
  runningPlanners: () => Promise<string[]>
  /** Subscribes to planner events for every session. Returns an unsubscribe function. */
  onPlannerEvent: (listener: (event: PlannerEvent) => void) => () => void
  /**
   * Attaches to a `building` session's terminal, starting Claude Code in its worktree if needed
   * (`--resume` after the first start). Output arrives through `onBuilderEvent`.
   */
  openBuilder: (sessionId: string, cols: number, rows: number) => Promise<BuilderTerminalOpen>
  writeBuilder: (sessionId: string, data: string) => void
  resizeBuilder: (sessionId: string, cols: number, rows: number) => void
  /** Ends the builder's Claude Code process; reopening resumes the conversation. */
  stopBuilder: (sessionId: string) => Promise<void>
  /** Session ids with a builder terminal running right now. */
  runningBuilders: () => Promise<string[]>
  onBuilderEvent: (listener: (event: BuilderTerminalEvent) => void) => () => void
  /** Sessions flagged as needing a look (finished, stopped with an error, or waiting). */
  listAttention: () => Promise<Attention[]>
  /**
   * Tells the main process which session is on screen (null for none), so it isn't flagged
   * while the window is focused, and clears its flag.
   */
  setViewing: (sessionId: string | null) => void
  /** The full list of flags, whenever it changes. */
  onAttentionChanged: (listener: (flags: Attention[]) => void) => () => void
  /** A notification was clicked: open that session. */
  onAttentionOpen: (listener: (target: AttentionOpen) => void) => () => void
  /**
   * Opens a plan or research document in the default Markdown app (the session's own plan or
   * main report when `path` is omitted).
   */
  openPlan: (sessionId: string, path?: string) => Promise<void>
  /**
   * Reads a plan from docs/plans, or for a research session one of its documents under docs/
   * (the session's own plan or main report when `path` is omitted).
   */
  readPlan: (sessionId: string, path?: string) => Promise<{ path: string; content: string } | null>
  /** Whether a Linear API key is stored; checks it against Linear when one is. */
  linearStatus: () => Promise<LinearStatus>
  /** Validates the key with Linear, then stores it encrypted. */
  setLinearApiKey: (key: string) => Promise<LinearStatus>
  clearLinearApiKey: () => Promise<LinearStatus>
  listLinearTeams: () => Promise<LinearTeam[]>
  listLinearInitiatives: (query: LinearInitiativesQuery) => Promise<LinearInitiative[]>
  /** One initiative with its long description and its projects. */
  getLinearInitiative: (id: string) => Promise<LinearInitiativeDetail>
  /** One project with its long description, milestones and latest update. */
  getLinearProject: (id: string) => Promise<LinearProjectDetail>
  /** The tree of `docs/` in the work folder, or null when it has no docs folder. */
  listDocs: () => Promise<DocsTree | null>
  /** Reads a doc (path relative to `docs/`) for preview. Rejects paths outside `docs/`. */
  readDoc: (path: string) => Promise<DocContent>
  /** Starts watching `docs/`; changes arrive through `onDocsChanged`. Replaces any earlier watch. */
  watchDocs: () => Promise<void>
  unwatchDocs: () => Promise<void>
  /** Changed paths relative to `docs/`, or null when unknown (refresh everything). */
  onDocsChanged: (listener: (paths: string[] | null) => void) => () => void
  /** Opens a doc in its default app. */
  openDoc: (path: string) => Promise<void>
  /** Opens an https link in the default browser. */
  openExternal: (url: string) => Promise<void>
  /** Active Linear users, sorted by name. */
  listLinearUsers: () => Promise<TeamLinearUser[]>
  /** Members of the GitHub org, sorted by login. Rejects when the token can't see them. */
  listOrgMembers: () => Promise<GitHubUser[]>
  /** Looks up one GitHub user by login; rejects when there is no such user. */
  getGitHubUser: (login: string) => Promise<GitHubUser>
  /** The team roster from `data/team.json` (empty when the file doesn't exist yet). */
  listTeam: () => Promise<TeamRoster>
  addTeamMember: (input: TeamMemberInput) => Promise<TeamMember>
  updateTeamMember: (id: string, input: TeamMemberInput) => Promise<TeamMember>
  /** Removes the member and their activity file. */
  removeTeamMember: (id: string) => Promise<void>
  /** The member's last saved activity, or null when there is none yet. */
  readTeamActivity: (id: string) => Promise<TeamMemberActivity | null>
  /** Fetches the member's Linear and GitHub activity, saves it and returns it. */
  refreshTeamActivity: (id: string) => Promise<TeamMemberActivity>
}
