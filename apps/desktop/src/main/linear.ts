import { app, safeStorage } from 'electron'
import { mkdir, readFile, rename, rm, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import type {
  LinearInitiative,
  LinearInitiativeDetail,
  LinearProject,
  LinearProjectDetail,
  LinearProjectIssue,
  LinearInitiativeStatus,
  LinearStatus,
  LinearTeam,
  TeamIssueInitiative,
  TeamLinearIssue,
  TeamLinearUser,
  TeamMemberProject
} from '../shared/types'

const ENDPOINT = 'https://api.linear.app/graphql'

/**
 * The API key lives in its own file, encrypted with the OS keychain, never in settings.json and
 * never sent to the renderer.
 */
function keyFile(): string {
  return join(app.getPath('userData'), 'linear.key')
}

/**
 * In development, `LINEAR_API_KEY` from `apps/desktop/.env` (see `.env.sample`) wins over a key
 * pasted in the app. Packaged builds never read `.env`, only the real environment.
 */
let envLoaded = false
function envKey(): string | null {
  if (!envLoaded) {
    envLoaded = true
    if (!app.isPackaged) {
      try {
        process.loadEnvFile(join(app.getAppPath(), '.env'))
      } catch {
        // No .env file; fine.
      }
    }
  }
  return process.env.LINEAR_API_KEY?.trim() || null
}

async function readKey(): Promise<string | null> {
  const fromEnv = envKey()
  if (fromEnv) return fromEnv
  try {
    const raw = await readFile(keyFile())
    return safeStorage.decryptString(raw)
  } catch {
    return null
  }
}

async function writeKey(key: string): Promise<void> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("This computer's keychain isn't available, so the key can't be stored safely.")
  }
  const file = keyFile()
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  await writeFile(tmp, safeStorage.encryptString(key), { mode: 0o600 })
  await rename(tmp, file)
}

async function gql<T>(key: string, query: string, variables?: Record<string, unknown>): Promise<T> {
  let res: Response
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      // Personal API keys go in the header as-is, without "Bearer".
      headers: { 'Content-Type': 'application/json', Authorization: key },
      body: JSON.stringify({ query, variables })
    })
  } catch (err) {
    throw new Error("Couldn't reach Linear. Check your connection.", { cause: err })
  }
  const body = (await res.json().catch(() => null)) as {
    data?: T
    errors?: { message: string; extensions?: { code?: string } }[]
  } | null
  if (
    res.status === 401 ||
    body?.errors?.some((e) => e.extensions?.code === 'AUTHENTICATION_ERROR')
  ) {
    throw new Error(
      'Linear rejected the API key. Create a new one in Linear → Settings → Security & access.'
    )
  }
  if (body?.errors?.length) throw new Error(`Linear: ${body.errors[0].message}`)
  if (!res.ok || !body?.data) throw new Error(`Linear answered ${res.status}.`)
  return body.data
}

async function requireKey(): Promise<string> {
  const key = await readKey()
  if (!key) throw new Error('Linear is not connected.')
  return key
}

const VIEWER = /* GraphQL */ `
  query Viewer {
    viewer {
      name
      email
    }
    organization {
      name
      urlKey
    }
  }
`

interface ViewerData {
  viewer: { name: string; email: string }
  organization: { name: string; urlKey: string }
}

function toStatus(data: ViewerData, source: 'env' | 'keychain'): LinearStatus {
  return {
    connected: true,
    source,
    user: data.viewer.name,
    email: data.viewer.email,
    organization: data.organization.name,
    urlKey: data.organization.urlKey
  }
}

export async function linearStatus(): Promise<LinearStatus> {
  const key = await readKey()
  if (!key) return { connected: false }
  return toStatus(await gql<ViewerData>(key, VIEWER), envKey() ? 'env' : 'keychain')
}

/** Checks the key against Linear before storing it, so a bad key is never saved. */
export async function setLinearApiKey(key: unknown): Promise<LinearStatus> {
  const trimmed = typeof key === 'string' ? key.trim() : ''
  if (!trimmed) throw new Error('Paste a Linear API key.')
  const status = toStatus(await gql<ViewerData>(trimmed, VIEWER), 'keychain')
  await writeKey(trimmed)
  return status
}

export async function clearLinearApiKey(): Promise<LinearStatus> {
  await rm(keyFile(), { force: true })
  return linearStatus()
}

export async function listLinearTeams(): Promise<LinearTeam[]> {
  const data = await gql<{ teams: { nodes: LinearTeam[] } }>(
    await requireKey(),
    /* GraphQL */ `
      query Teams {
        teams(first: 100) {
          nodes {
            id
            name
            key
            color
            icon
          }
        }
      }
    `
  )
  return data.teams.nodes.sort((a, b) => a.name.localeCompare(b.name))
}

const INITIATIVES = /* GraphQL */ `
  # Sizes stay small: Linear rejects a query whose possible nodes (initiatives x projects) exceed
  # its complexity limit ("Query too complex").
  query Initiatives($filter: InitiativeFilter, $after: String) {
    initiatives(first: 25, after: $after, filter: $filter) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        id
        name
        description
        icon
        color
        url
        status
        priority
        health
        targetDate
        sortOrder
        owner {
          id
          name
          displayName
          avatarUrl
        }
        leadTeam {
          id
          name
          key
          color
          icon
        }
        projects(first: 50) {
          nodes {
            id
            status {
              type
            }
          }
        }
      }
    }
  }
`

interface InitiativeNode {
  id: string
  name: string
  description: string | null
  icon: string | null
  color: string | null
  url: string
  status: LinearInitiativeStatus
  priority: number
  health: LinearInitiative['health']
  targetDate: string | null
  sortOrder: number
  owner: LinearInitiative['owner']
  leadTeam: LinearTeam | null
  projects: { nodes: { id: string; status: { type: string } | null }[] }
}

function toInitiative(n: InitiativeNode): LinearInitiative {
  const projects = n.projects.nodes
  const type = (p: (typeof projects)[number]): string => p.status?.type ?? ''
  return {
    id: n.id,
    name: n.name,
    description: n.description,
    icon: n.icon,
    color: n.color,
    url: n.url,
    status: n.status,
    priority: n.priority,
    health: n.health,
    targetDate: n.targetDate,
    owner: n.owner,
    leadTeam: n.leadTeam,
    projectCount: projects.filter((p) => type(p) !== 'canceled').length,
    completedProjectCount: projects.filter((p) => type(p) === 'completed').length,
    activeProjectCount: projects.filter((p) => type(p) === 'started').length
  }
}

export async function listLinearInitiatives(input: unknown): Promise<LinearInitiative[]> {
  const { leadTeamId, statuses } = (input ?? {}) as {
    leadTeamId?: string | null
    statuses?: LinearInitiativeStatus[] | null
  }
  const filter: Record<string, unknown> = {}
  if (typeof leadTeamId === 'string' && leadTeamId) filter.leadTeam = { id: { eq: leadTeamId } }
  if (Array.isArray(statuses) && statuses.length) filter.status = { in: statuses }

  const key = await requireKey()
  const nodes: InitiativeNode[] = []
  let after: string | null = null
  // A handful of pages at most; stop there so a huge workspace can't hang the view.
  for (let page = 0; page < 10; page++) {
    const data: {
      initiatives: {
        pageInfo: { hasNextPage: boolean; endCursor: string }
        nodes: InitiativeNode[]
      }
    } = await gql(key, INITIATIVES, { filter, after })
    nodes.push(...data.initiatives.nodes)
    if (!data.initiatives.pageInfo.hasNextPage) break
    after = data.initiatives.pageInfo.endCursor
  }

  return nodes.sort((a, b) => a.sortOrder - b.sortOrder).map(toInitiative)
}

const USER = 'id name displayName avatarUrl'
const TEAM = 'id name key color icon'

/** The fields a project row needs, shared by the initiative detail and the project detail. */
const PROJECT_FIELDS = `
  id
  name
  description
  icon
  color
  url
  priority
  health
  progress
  startDate
  targetDate
  status { name type color }
  lead { ${USER} }
`

function requireId(id: unknown): string {
  if (typeof id !== 'string' || !id) throw new Error('Missing id.')
  return id
}

export async function getLinearInitiative(id: unknown): Promise<LinearInitiativeDetail> {
  const data = await gql<{
    initiative: InitiativeNode & {
      content: string | null
      projects: { nodes: (LinearProject & { status: LinearProject['status'] })[] }
    }
  }>(
    await requireKey(),
    `query Initiative($id: String!) {
      initiative(id: $id) {
        id name description icon color url status priority health targetDate sortOrder content
        owner { ${USER} }
        leadTeam { ${TEAM} }
        projects(first: 100) { nodes { ${PROJECT_FIELDS} } }
      }
    }`,
    { id: requireId(id) }
  )
  const n = data.initiative
  return {
    ...toInitiative(n),
    content: n.content,
    projects: [...n.projects.nodes].sort(byProjectStatus)
  }
}

/** In progress first, then planned, backlog, paused, completed, canceled; then by name. */
const STATUS_ORDER = ['started', 'planned', 'backlog', 'paused', 'completed', 'canceled']
function byProjectStatus(a: LinearProject, b: LinearProject): number {
  const rank = (p: LinearProject): number => {
    const i = STATUS_ORDER.indexOf(p.status?.type ?? '')
    return i === -1 ? STATUS_ORDER.length : i
  }
  return rank(a) - rank(b) || a.name.localeCompare(b.name)
}

const PROJECT_ISSUES = /* GraphQL */ `
  query ProjectIssues($id: String!, $after: String) {
    project(id: $id) {
      issues(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id identifier title url priority updatedAt
          state { name type color position }
          assignee { ${USER} }
          team { ${TEAM} }
        }
      }
    }
  }
`

/** At most this many pages of 100 issues, so a huge project can't hang the page. */
const ISSUE_PAGES = 5

/** The project's issues, sorted for display, in a query of its own to stay under Linear's complexity limit. */
async function listProjectIssues(
  key: string,
  id: string
): Promise<{ issues: LinearProjectIssue[]; truncated: boolean }> {
  const issues: LinearProjectIssue[] = []
  let after: string | null = null
  let truncated = false
  for (let page = 0; page < ISSUE_PAGES; page++) {
    const data: {
      project: {
        issues: {
          pageInfo: { hasNextPage: boolean; endCursor: string }
          nodes: LinearProjectIssue[]
        }
      }
    } = await gql(key, PROJECT_ISSUES, { id, after })
    issues.push(...data.project.issues.nodes)
    if (!data.project.issues.pageInfo.hasNextPage) break
    if (page === ISSUE_PAGES - 1) truncated = true
    after = data.project.issues.pageInfo.endCursor
  }
  return { issues: issues.sort(byIssueState), truncated }
}

/** In progress first, then todo, backlog, triage, done, canceled. */
const ISSUE_STATE_ORDER = ['started', 'unstarted', 'backlog', 'triage', 'completed', 'canceled']
function byIssueState(a: LinearProjectIssue, b: LinearProjectIssue): number {
  const rank = (i: LinearProjectIssue): number => {
    const r = ISSUE_STATE_ORDER.indexOf(i.state.type)
    return r === -1 ? ISSUE_STATE_ORDER.length : r
  }
  // 1 urgent … 4 low, then 0 (no priority) last.
  const prio = (i: LinearProjectIssue): number => (i.priority === 0 ? 5 : i.priority)
  return (
    rank(a) - rank(b) ||
    a.state.position - b.state.position ||
    prio(a) - prio(b) ||
    b.updatedAt.localeCompare(a.updatedAt)
  )
}

export async function getLinearProject(id: unknown): Promise<LinearProjectDetail> {
  const key = await requireKey()
  const projectId = requireId(id)
  const [data, { issues, truncated }] = await Promise.all([
    gql<{
      project: LinearProject & {
        content: string | null
        teams: { nodes: LinearTeam[] }
        initiatives: { nodes: { id: string; name: string }[] }
        projectMilestones: {
          nodes: {
            id: string
            name: string
            targetDate: string | null
            progress: number
            sortOrder: number
          }[]
        }
        lastUpdate: {
          body: string
          health: LinearProjectDetail['health']
          createdAt: string
          user: { name: string } | null
        } | null
      }
    }>(
      key,
      `query Project($id: String!) {
      project(id: $id) {
        ${PROJECT_FIELDS}
        content
        teams(first: 10) { nodes { ${TEAM} } }
        initiatives(first: 10) { nodes { id name } }
        projectMilestones(first: 50) { nodes { id name targetDate progress sortOrder } }
        lastUpdate { body health createdAt user { name } }
      }
    }`,
      { id: projectId }
    ),
    listProjectIssues(key, projectId)
  ])
  const p = data.project
  return {
    ...p,
    teams: p.teams.nodes,
    initiatives: p.initiatives.nodes,
    milestones: [...p.projectMilestones.nodes]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(({ id, name, targetDate, progress }) => ({ id, name, targetDate, progress })),
    lastUpdate: p.lastUpdate
      ? {
          body: p.lastUpdate.body,
          health: p.lastUpdate.health,
          createdAt: p.lastUpdate.createdAt,
          author: p.lastUpdate.user?.name ?? null
        }
      : null,
    issues,
    issuesTruncated: truncated
  }
}

/** Active users in the Linear workspace, for linking team members. */
export async function listLinearUsers(): Promise<TeamLinearUser[]> {
  const data = await gql<{ users: { nodes: TeamLinearUser[] } }>(
    await requireKey(),
    /* GraphQL */ `
      query Users {
        users(first: 250, filter: { active: { eq: true } }) {
          nodes {
            id
            name
            displayName
            email
            avatarUrl
          }
        }
      }
    `
  )
  return data.users.nodes.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  )
}

/**
 * A member's issues only count inside projects of the Active initiatives led by this team (the
 * Linear section's default view), so side projects and other teams' work stay out.
 */
const TEAM_INITIATIVES_LEAD = 'LUC2'

/** The project fields the Team view needs, with initiatives to pick its JTBD from. */
const ISSUE_PROJECT = `
  id name url icon color progress
  status { name type color }
  initiatives(first: 5) { nodes { id name url icon color status leadTeam { key } } }
`

/** Completed states that aren't finished work, left out of a member's done issues. */
const NOT_WORK_STATES = new Set(['not an issue'])

/**
 * Issues assigned to `userId` that are in progress (state type `started`), plus those completed
 * (type `completed`, e.g. Done or Deployed) in the last `completedDays` days. Only issues in a
 * project of an Active initiative led by TEAM_INITIATIVES_LEAD, or in a KTLO project of that team
 * even outside any initiative. Who leads the project doesn't matter: issues are picked by assignee.
 * Issues with no project are left out. Newest update first.
 */
export async function listAssigneeIssues(
  userId: string,
  completedDays: number
): Promise<TeamLinearIssue[]> {
  const key = await requireKey()
  const nodes: TeamLinearIssue[] = []
  let after: string | null = null
  // A few pages at most, so a very busy person can't hang the refresh.
  for (let page = 0; page < 5; page++) {
    const data: {
      issues: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: TeamLinearIssue[] }
    } = await gql(
      key,
      `query AssigneeIssues(
        $id: ID!
        $since: DateTimeOrDuration!
        $leadTeam: String!
        $after: String
      ) {
        issues(
          first: 100
          after: $after
          orderBy: updatedAt
          filter: {
            assignee: { id: { eq: $id } }
            and: [
              {
                or: [
                  { state: { type: { eq: "started" } } }
                  { state: { type: { eq: "completed" } }, completedAt: { gte: $since } }
                ]
              }
              {
                # Two project conditions at the issue level: an or inside one project filter
                # matches projects that meet neither.
                or: [
                  {
                    project: {
                      initiatives: {
                        some: { status: { eq: "Active" }, leadTeam: { key: { eq: $leadTeam } } }
                      }
                    }
                  }
                  {
                    project: {
                      name: { containsIgnoreCase: "KTLO" }
                      accessibleTeams: { some: { key: { eq: $leadTeam } } }
                    }
                  }
                ]
              }
            ]
          }
        ) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id identifier title url priority updatedAt completedAt
            state { name color type }
            team { ${TEAM} }
            project { ${ISSUE_PROJECT} }
          }
        }
      }`,
      {
        id: requireId(userId),
        since: `-P${completedDays}D`,
        leadTeam: TEAM_INITIATIVES_LEAD,
        after
      }
    )
    nodes.push(...data.issues.nodes)
    if (!data.issues.pageInfo.hasNextPage) break
    after = data.issues.pageInfo.endCursor
  }
  return nodes
    .filter((n) => !NOT_WORK_STATES.has(n.state.name.trim().toLowerCase()))
    .map((n) => ({ ...n, project: n.project && withInitiative(n.project) }))
}

type RawIssueProject = NonNullable<TeamLinearIssue['project']> & {
  initiatives?: {
    nodes: (TeamIssueInitiative & { status: string; leadTeam: { key: string } | null })[]
  }
}

/**
 * Projects `userId` leads or is a member of that aren't finished (any status but completed or
 * canceled: backlog, planned, started, paused), so they show even with no issues assigned. Same scope as the issues: in an
 * Active initiative led by TEAM_INITIATIVES_LEAD, or a KTLO project of that team.
 */
export async function listMemberProjects(userId: string): Promise<TeamMemberProject[]> {
  const id = requireId(userId)
  const data = await gql<{
    projects: {
      nodes: (RawIssueProject & {
        lead: { id: string } | null
        teams: { nodes: { key: string }[] }
      })[]
    }
  }>(
    await requireKey(),
    `query MemberProjects($id: ID!) {
      projects(
        first: 100
        filter: {
          or: [{ lead: { id: { eq: $id } } }, { members: { some: { id: { eq: $id } } } }]
          status: { type: { nin: ["completed", "canceled"] } }
        }
      ) {
        nodes {
          ${ISSUE_PROJECT}
          lead { id }
          teams(first: 5) { nodes { key } }
        }
      }
    }`,
    { id }
  )
  const projects: TeamMemberProject[] = []
  for (const { lead, teams, ...raw } of data.projects.nodes) {
    const project = withInitiative(raw)
    if (!project) continue
    const ktlo =
      /ktlo/i.test(project.name) && teams.nodes.some((t) => t.key === TEAM_INITIATIVES_LEAD)
    if (!project.initiative && !ktlo) continue
    projects.push({ ...project, role: lead?.id === id ? 'lead' : 'member' })
  }
  return projects
}

/**
 * Picks the project's initiative to group it under: an Active one led by TEAM_INITIATIVES_LEAD,
 * preferring a JTBD when a project sits in several.
 */
function withInitiative(raw: RawIssueProject): NonNullable<TeamLinearIssue['project']> {
  const { initiatives, ...project } = raw
  const candidates = (initiatives?.nodes ?? []).filter(
    (i) => i.status === 'Active' && i.leadTeam?.key === TEAM_INITIATIVES_LEAD
  )
  const pick = candidates.find((i) => /^JTBD\b/i.test(i.name)) ?? candidates[0] ?? null
  return {
    ...project,
    initiative: pick
      ? { id: pick.id, name: pick.name, url: pick.url, icon: pick.icon, color: pick.color }
      : null
  }
}
