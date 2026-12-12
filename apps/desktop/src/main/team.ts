import { randomUUID } from 'crypto'
import { readFile, rm } from 'fs/promises'
import { join } from 'path'
import { getGitHubUser, isGitHubLogin, listMergedToMain } from './github'
import { listAssigneeIssues, listMemberProjects } from './linear'
import { scanWorkspace } from './workspace'
import { queueFileTask, writeJsonAtomic } from './json-file'
import { TEAM_ACTIVITY_FIELDS } from '../shared/types'
import type {
  GitHubUser,
  TeamLinearUser,
  TeamMember,
  TeamMemberActivity,
  TeamLinearIssue,
  TeamMemberInput,
  TeamMemberProject,
  TeamMergedPr,
  TeamRoster
} from '../shared/types'

/**
 * The team roster lives in `data/team.json` in the work folder, and each member's last fetched
 * activity in `data/team/<memberId>.json`. Both folders are created on the first write.
 */
const ROSTER_VERSION = 1
const ACTIVITY_VERSION = 1
/** How far back merged PRs and completed issues are counted. */
const MERGED_DAYS = 14

export class TeamDataError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Member ids become file names, so only UUIDs are accepted; nothing can reach outside data/team/. */
function requireMemberId(id: unknown): string {
  if (typeof id !== 'string' || !UUID.test(id)) throw new Error('Not a team member id.')
  return id
}

function rosterPath(root: string): string {
  return join(root, 'data', 'team.json')
}

function activityPath(root: string, id: string): string {
  return join(root, 'data', 'team', `${requireMemberId(id)}.json`)
}

function emptyRoster(): TeamRoster {
  return { version: ROSTER_VERSION, updatedAt: new Date().toISOString(), members: [] }
}

function parseRoster(raw: string, file: string): TeamRoster {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    throw new TeamDataError(`${file} is not valid JSON. Fix or delete it to continue.`)
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new TeamDataError(`${file} must contain a JSON object.`)
  }
  const { version, members } = data as { version?: unknown; members?: unknown }
  if (typeof version !== 'number') throw new TeamDataError(`${file} has no "version" field.`)
  if (version > ROSTER_VERSION) {
    throw new TeamDataError(
      `${file} was written by a newer version of the app (v${version}). Update the app to open it.`
    )
  }
  if (!Array.isArray(members)) throw new TeamDataError(`${file} has no "members" list.`)
  return data as TeamRoster
}

export async function listTeam(root: string): Promise<TeamRoster> {
  const file = rosterPath(root)
  try {
    return parseRoster(await readFile(file, 'utf8'), file)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return emptyRoster()
    throw err
  }
}

/** Read-modify-write of the roster through its write queue. */
function updateRoster<T>(root: string, fn: (roster: TeamRoster) => T): Promise<T> {
  const file = rosterPath(root)
  return queueFileTask(file, async () => {
    const roster = structuredClone(await listTeam(root))
    const result = fn(roster)
    roster.version = ROSTER_VERSION
    roster.updatedAt = new Date().toISOString()
    await writeJsonAtomic(file, roster, { mkdirs: true })
    return result
  })
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function cleanLinear(value: unknown): TeamLinearUser | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const id = str(v.id)
  if (!id) throw new Error('The Linear user has no id.')
  return {
    id,
    name: str(v.name),
    displayName: str(v.displayName),
    email: str(v.email),
    avatarUrl: str(v.avatarUrl) || null
  }
}

function cleanGitHub(value: unknown): GitHubUser | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (!isGitHubLogin(v.login)) throw new Error('That is not a valid GitHub login.')
  return { login: v.login, name: str(v.name) || null, avatarUrl: str(v.avatarUrl) || null }
}

/** Spanish name particles kept lowercase inside a name: "María de la Cruz". */
const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y'])

/**
 * Capitalizes each word of a name and lowercases the rest, so "JOSE ARTURO AGUILERA ROMERO"
 * becomes "Jose Arturo Aguilera Romero". Parts after a hyphen or apostrophe are capitalized too.
 */
export function capitalizeName(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .map((word, i) => {
      const lower = word.toLocaleLowerCase('es')
      if (i > 0 && PARTICLES.has(lower)) return lower
      return lower.replace(
        /(^|[-'’])(\p{L})/gu,
        (_, sep: string, ch: string) => sep + ch.toLocaleUpperCase('es')
      )
    })
    .join(' ')
}

function cleanInput(input: unknown): TeamMemberInput {
  const v = (input ?? {}) as Record<string, unknown>
  const name = capitalizeName(str(v.name))
  if (!name) throw new Error('Give the member a full name.')
  const nickname = capitalizeName(str(v.nickname)) || null
  const role = str(v.role).trim() || null
  return { name, nickname, role, linear: cleanLinear(v.linear), github: cleanGitHub(v.github) }
}

/** No two members may share a Linear user or a GitHub login. */
function checkUnique(roster: TeamRoster, input: TeamMemberInput, exceptId?: string): void {
  for (const m of roster.members) {
    if (m.id === exceptId) continue
    if (input.linear && m.linear?.id === input.linear.id) {
      throw new Error(`${m.nickname || m.name} is already linked to that Linear user.`)
    }
    if (input.github && m.github?.login.toLowerCase() === input.github.login.toLowerCase()) {
      throw new Error(`${m.nickname || m.name} is already linked to @${input.github.login}.`)
    }
  }
}

/**
 * A login typed by hand comes without an avatar; check it exists on GitHub and fill it in.
 * Logins picked from the org list already carry one.
 */
async function resolveGitHub(user: GitHubUser | null): Promise<GitHubUser | null> {
  if (!user || user.avatarUrl) return user
  return getGitHubUser(user.login)
}

export async function addMember(root: string, input: unknown): Promise<TeamMember> {
  const clean = cleanInput(input)
  clean.github = await resolveGitHub(clean.github)
  return updateRoster(root, (roster) => {
    checkUnique(roster, clean)
    const now = new Date().toISOString()
    const member: TeamMember = { id: randomUUID(), ...clean, createdAt: now, updatedAt: now }
    roster.members.push(member)
    return member
  })
}

export async function updateMember(root: string, id: unknown, input: unknown): Promise<TeamMember> {
  const memberId = requireMemberId(id)
  const clean = cleanInput(input)
  clean.github = await resolveGitHub(clean.github)
  return updateRoster(root, (roster) => {
    const index = roster.members.findIndex((m) => m.id === memberId)
    if (index === -1) throw new Error('That team member no longer exists.')
    checkUnique(roster, clean, memberId)
    const member: TeamMember = {
      ...roster.members[index],
      ...clean,
      updatedAt: new Date().toISOString()
    }
    roster.members[index] = member
    return member
  })
}

export async function removeMember(root: string, id: unknown): Promise<void> {
  const memberId = requireMemberId(id)
  await updateRoster(root, (roster) => {
    roster.members = roster.members.filter((m) => m.id !== memberId)
  })
  const file = activityPath(root, memberId)
  await queueFileTask(file, () => rm(file, { force: true }))
}

/** The member's saved activity, or null when there is none or it can't be read. */
export async function readMemberActivity(
  root: string,
  id: unknown
): Promise<TeamMemberActivity | null> {
  const memberId = requireMemberId(id)
  try {
    const data = JSON.parse(await readFile(activityPath(root, memberId), 'utf8')) as unknown
    const a = data as Partial<TeamMemberActivity> | null
    // A bad file counts as "no snapshot yet"; the next refresh overwrites it.
    if (
      !a ||
      typeof a !== 'object' ||
      a.version !== ACTIVITY_VERSION ||
      a.memberId !== memberId ||
      !Array.isArray(a.linear?.issues) ||
      !Array.isArray(a.github?.merged)
    ) {
      return null
    }
    return a as TeamMemberActivity
  } catch {
    return null
  }
}

/** Merged PRs, counting only repos with a folder in the work folder. */
async function mergedInLocalRepos(
  root: string,
  login: string,
  since: string
): Promise<TeamMergedPr[]> {
  const { repos } = await scanWorkspace(root)
  if (repos.length === 0) throw new Error('No repos in the work folder to check.')
  return listMergedToMain(login, since, new Set(repos.map((r) => r.name.toLowerCase())))
}

function daysAgo(days: number): string {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  return d.toISOString().slice(0, 10)
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/**
 * Fetches Linear and GitHub in parallel and saves the result. A source that fails keeps its
 * previous data and records its error; one failing source never fails the whole refresh.
 */
export async function refreshMemberActivity(
  root: string,
  id: unknown
): Promise<TeamMemberActivity> {
  const memberId = requireMemberId(id)
  const member = (await listTeam(root)).members.find((m) => m.id === memberId)
  if (!member) throw new Error('That team member no longer exists.')

  const since = daysAgo(MERGED_DAYS)
  const [issues, merged] = await Promise.allSettled([
    member.linear
      ? Promise.all([
          listAssigneeIssues(member.linear.id, MERGED_DAYS),
          listMemberProjects(member.linear.id)
        ])
      : Promise.resolve<[TeamLinearIssue[], TeamMemberProject[]]>([[], []]),
    member.github ? mergedInLocalRepos(root, member.github.login, since) : Promise.resolve([])
  ])

  const file = activityPath(root, memberId)
  return queueFileTask(file, async () => {
    // The member may have been removed while fetching; don't bring their file back.
    if (!(await listTeam(root)).members.some((m) => m.id === memberId)) {
      throw new Error('That team member no longer exists.')
    }
    const previous = await readMemberActivity(root, memberId)
    const now = new Date().toISOString()
    const next: TeamMemberActivity = {
      version: ACTIVITY_VERSION,
      fields: TEAM_ACTIVITY_FIELDS,
      memberId,
      refreshedAt: now,
      linear:
        issues.status === 'fulfilled'
          ? { fetchedAt: now, error: null, issues: issues.value[0], projects: issues.value[1] }
          : {
              fetchedAt: previous?.linear.fetchedAt ?? now,
              error: linearError(issues.reason),
              issues: previous?.linear.issues ?? [],
              projects: previous?.linear.projects ?? []
            },
      github:
        merged.status === 'fulfilled'
          ? { fetchedAt: now, error: null, since, merged: merged.value }
          : {
              fetchedAt: previous?.github.fetchedAt ?? now,
              error: message(merged.reason),
              since: previous?.github.since ?? since,
              merged: previous?.github.merged ?? []
            }
    }
    await writeJsonAtomic(file, next, { mkdirs: true })
    return next
  })
}

function linearError(err: unknown): string {
  const text = message(err)
  return text === 'Linear is not connected.' ? 'Connect Linear in the Linear section.' : text
}
