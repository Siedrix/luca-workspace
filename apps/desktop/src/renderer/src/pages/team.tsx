import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronRight,
  CircleCheck,
  CircleDot,
  ExternalLink,
  GitMerge,
  Hexagon,
  Pencil,
  Rocket,
  Plus,
  RefreshCw,
  Trash2,
  Users
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Alert, Avatar, PriorityLabel, TeamBadge } from '@/components/linear/bits'
import { MemberForm } from '@/components/team/member-form'
import { githubAvatarUser, memberLabel, without } from '@/lib/team'
import { ipcErrorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import type {
  TeamIssueInitiative,
  TeamLinearIssue,
  TeamMember,
  TeamMemberActivity,
  TeamMemberProject,
  TeamMergedPr
} from '../../../shared/types'
import { TEAM_ACTIVITY_FIELDS } from '../../../shared/types'

const MEMBER_KEY = 'team.member'
/** A snapshot older than this is refreshed when its member is selected. */
const STALE_MS = 5 * 60_000

function storedMember(): string | null {
  try {
    return localStorage.getItem(MEMBER_KEY)
  } catch {
    return null
  }
}

function rememberMember(id: string | null): void {
  try {
    if (id) localStorage.setItem(MEMBER_KEY, id)
    else localStorage.removeItem(MEMBER_KEY)
  } catch {
    // Remembering the selection is a convenience; ignore storage failures.
  }
}

/** Activity per member id; null means "no snapshot yet". */
type Activities = Record<string, TeamMemberActivity | null>

/** The Team section: the roster on the left, the selected member's activity on the right. */
export function Team(): React.JSX.Element {
  const [members, setMembers] = useState<TeamMember[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(storedMember)
  const [activities, setActivities] = useState<Activities>({})
  const [refreshing, setRefreshing] = useState<Record<string, boolean>>({})
  const [refreshErrors, setRefreshErrors] = useState<Record<string, string>>({})
  const [form, setForm] = useState<{ member?: TeamMember } | null>(null)
  // Member ids with a refresh in flight, so a second one isn't started.
  const inFlight = useRef(new Set<string>())
  // The Linear workspace's URL key, for profile links; null when Linear isn't connected.
  const [linearUrlKey, setLinearUrlKey] = useState<string | null>(null)

  useEffect(() => {
    window.api
      .linearStatus()
      .then((s) => setLinearUrlKey(s.connected ? s.urlKey : null))
      .catch(() => setLinearUrlKey(null))
  }, [])

  const load = useCallback(async (): Promise<void> => {
    try {
      const roster = await window.api.listTeam()
      setMembers(roster.members)
      setLoadError(null)
      // Cached snapshots for every member, so the roster can show counts. Reads are local files.
      const entries = await Promise.all(
        roster.members.map(
          async (m) => [m.id, await window.api.readTeamActivity(m.id).catch(() => null)] as const
        )
      )
      setActivities((prev) => ({ ...Object.fromEntries(entries), ...pickFresh(prev, entries) }))
    } catch (err) {
      setLoadError(ipcErrorMessage(err))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const refresh = useCallback(async (id: string): Promise<void> => {
    if (inFlight.current.has(id)) return
    inFlight.current.add(id)
    setRefreshing((r) => ({ ...r, [id]: true }))
    try {
      const next = await window.api.refreshTeamActivity(id)
      setActivities((a) => ({ ...a, [id]: next }))
      setRefreshErrors((e) => without(e, id))
    } catch (err) {
      setRefreshErrors((e) => ({ ...e, [id]: ipcErrorMessage(err) }))
    } finally {
      inFlight.current.delete(id)
      setRefreshing((r) => without(r, id))
    }
  }, [])

  // Fall back to the first member when nothing (or a removed member) is selected.
  const selected =
    members?.find((m) => m.id === selectedId) ?? (members && members.length ? members[0] : null)

  // On select: the cached snapshot shows right away; refresh it when missing or stale.
  const selectedKey = selected?.id ?? null
  const activityLoaded = selectedKey !== null && selectedKey in activities
  const selectedActivity = selectedKey ? activities[selectedKey] : undefined
  useEffect(() => {
    if (!selectedKey || !activityLoaded) return
    const age = selectedActivity
      ? Date.now() - new Date(selectedActivity.refreshedAt).getTime()
      : Infinity
    // Saved by an older version of the app: refresh to get the newer fields, however recent.
    const outdated = !!selectedActivity && (selectedActivity.fields ?? 1) < TEAM_ACTIVITY_FIELDS
    if (age > STALE_MS || outdated) void refresh(selectedKey)
    // Only when the selection changes or its snapshot first arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, activityLoaded, refresh])

  const select = (id: string): void => {
    setSelectedId(id)
    rememberMember(id)
  }

  const onSaved = (member: TeamMember): void => {
    const editing = !!form?.member
    setForm(null)
    setMembers((list) => {
      if (!list) return [member]
      return editing ? list.map((m) => (m.id === member.id ? member : m)) : [...list, member]
    })
    if (editing) {
      // Linked accounts may have changed; fetch again.
      void refresh(member.id)
    } else {
      setActivities((a) => ({ ...a, [member.id]: null }))
      select(member.id)
    }
  }

  const remove = async (member: TeamMember): Promise<void> => {
    await window.api.removeTeamMember(member.id)
    setMembers((list) => list?.filter((m) => m.id !== member.id) ?? null)
    setActivities((a) => without(a, member.id))
    if (selectedId === member.id) {
      setSelectedId(null)
      rememberMember(null)
    }
  }

  if (loadError) {
    return (
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-4 p-8">
        <Alert>{loadError}</Alert>
        <Button variant="outline" className="self-start" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-72 shrink-0 flex-col border-r">
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <h1 className="text-sm font-medium">Team</h1>
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => setForm({})}>
            <Plus /> Add member
          </Button>
        </div>
        <ul className="min-h-0 flex-1 overflow-auto p-2">
          {members?.map((m) => (
            <RosterRow
              key={m.id}
              member={m}
              activity={activities[m.id] ?? null}
              active={m.id === selected?.id}
              onClick={() => select(m.id)}
            />
          ))}
          {members && members.length === 0 && (
            <li className="px-3 py-8 text-center text-sm text-muted-foreground">
              No team members yet.
            </li>
          )}
        </ul>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {selected ? (
          <MemberDetail
            key={selected.id}
            member={selected}
            linearUrlKey={linearUrlKey}
            activity={activities[selected.id] ?? null}
            refreshing={!!refreshing[selected.id]}
            refreshError={refreshErrors[selected.id] ?? null}
            onRefresh={() => void refresh(selected.id)}
            onEdit={() => setForm({ member: selected })}
            onRemove={() => remove(selected)}
          />
        ) : members ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
            <Users className="size-8" />
            <p>Add a team member to see their work in Linear and GitHub.</p>
            <Button size="sm" onClick={() => setForm({})}>
              <Plus /> Add member
            </Button>
          </div>
        ) : null}
      </section>

      {form && <MemberForm member={form.member} onSaved={onSaved} onCancel={() => setForm(null)} />}
    </div>
  )
}

/** Snapshots already in state that are newer than the ones just read from disk. */
function pickFresh(
  prev: Activities,
  read: ReadonlyArray<readonly [string, TeamMemberActivity | null]>
): Activities {
  const out: Activities = {}
  for (const [id, disk] of read) {
    const mine = prev[id]
    if (mine && (!disk || mine.refreshedAt > disk.refreshedAt)) out[id] = mine
  }
  return out
}

function memberAvatar(member: TeamMember): React.JSX.Element {
  if (member.linear) return <Avatar user={{ ...member.linear, name: memberLabel(member) }} />
  if (member.github)
    return <Avatar user={{ ...githubAvatarUser(member.github), name: memberLabel(member) }} />
  return (
    <Avatar user={{ id: member.id, name: memberLabel(member), displayName: '', avatarUrl: null }} />
  )
}

function RosterRow({
  member,
  activity,
  active,
  onClick
}: {
  member: TeamMember
  activity: TeamMemberActivity | null
  active: boolean
  onClick: () => void
}): React.JSX.Element {
  const missing = [!member.linear && 'Linear', !member.github && 'GitHub'].filter(Boolean)
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? 'true' : undefined}
        className={cn(
          'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
          active ? 'bg-muted' : 'hover:bg-muted/60'
        )}
      >
        {memberAvatar(member)}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-medium" title={member.name}>
              {memberLabel(member)}
            </span>
            {member.role && (
              <span className="truncate text-xs text-muted-foreground">{member.role}</span>
            )}
            {missing.length > 0 && (
              <span
                className="size-1.5 shrink-0 rounded-full bg-amber-500"
                title={`No ${missing.join(' or ')} account linked`}
                aria-label={`No ${missing.join(' or ')} account linked`}
              />
            )}
          </span>
          <span className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
            <span className="flex items-center gap-1" title="Issues in progress">
              <CircleDot className="size-3" aria-hidden />
              {member.linear && activity
                ? activity.linear.issues.filter((i) => !isDone(i)).length
                : '—'}
            </span>
            <span className="flex items-center gap-1" title="Merged to main in the last 14 days">
              <GitMerge className="size-3" aria-hidden />
              {member.github && activity ? activity.github.merged.length : '—'}
            </span>
          </span>
        </span>
      </button>
    </li>
  )
}

function MemberDetail({
  member,
  linearUrlKey,
  activity,
  refreshing,
  refreshError,
  onRefresh,
  onEdit,
  onRemove
}: {
  member: TeamMember
  linearUrlKey: string | null
  activity: TeamMemberActivity | null
  refreshing: boolean
  refreshError: string | null
  onRefresh: () => void
  onEdit: () => void
  onRemove: () => Promise<void>
}): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  // Re-render now and then so "Updated 5m ago" stays true.
  const [, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30_000)
    return () => clearInterval(t)
  }, [])

  const linearUrl =
    member.linear && linearUrlKey
      ? `https://linear.app/${linearUrlKey}/profiles/${encodeURIComponent(member.linear.displayName)}`
      : null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b px-6 py-3">
        {memberAvatar(member)}
        <h2 className="truncate text-base font-semibold">{memberLabel(member)}</h2>
        {member.nickname && member.nickname !== member.name && (
          <span className="truncate text-sm text-muted-foreground">{member.name}</span>
        )}
        {member.role && (
          <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
            {member.role}
          </span>
        )}
        <div className="flex items-center gap-1">
          {member.linear && linearUrl && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => window.api.openExternal(linearUrl)}
              title={member.linear.email}
            >
              <ExternalLink /> Linear
            </Button>
          )}
          {member.github && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => window.api.openExternal(`https://github.com/${member.github!.login}`)}
            >
              <ExternalLink /> @{member.github.login}
            </Button>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1">
          <span className="mr-1 text-xs text-muted-foreground">
            {refreshing
              ? 'Refreshing…'
              : activity
                ? `Updated ${relativeTime(activity.refreshedAt)}`
                : 'Not loaded yet'}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Refresh"
            title="Refresh"
            onClick={onRefresh}
            disabled={refreshing}
          >
            <RefreshCw className={cn(refreshing && 'animate-spin')} />
          </Button>
          <Button variant="ghost" size="sm" onClick={onEdit}>
            <Pencil /> Edit
          </Button>
          {confirming ? (
            <>
              <Button
                variant="destructive"
                size="sm"
                onClick={() =>
                  onRemove().catch((err) => {
                    setRemoveError(ipcErrorMessage(err))
                    setConfirming(false)
                  })
                }
              >
                Remove {memberLabel(member)}?
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => (setConfirming(true), setRemoveError(null))}
            >
              <Trash2 /> Remove
            </Button>
          )}
        </div>
      </header>

      {(refreshError || removeError) && (
        <div className="px-6 pt-4">
          <Alert>{refreshError ?? removeError}</Alert>
        </div>
      )}
      {/* Two columns, each scrolling on its own: Linear on the left, GitHub on the right. */}
      <div className="grid min-h-0 flex-1 grid-cols-2 divide-x">
        <Section
          title="Issues"
          source="Luca Tech initiatives · in progress, and done in the last 14 days"
          count={member.linear && activity ? issueCounts(activity.linear.issues) : null}
        >
          {!member.linear ? (
            <Empty>No Linear user linked. Edit the member to link one.</Empty>
          ) : !activity ? (
            <Empty>{refreshing ? 'Loading…' : 'Not loaded yet.'}</Empty>
          ) : (
            <>
              {activity.linear.error && <Alert>{activity.linear.error}</Alert>}
              {activity.linear.issues.length === 0 &&
              !activity.linear.projects?.length &&
              !activity.linear.error ? (
                <Empty>
                  Nothing in progress or done in the last 14 days in Luca Tech initiatives.
                </Empty>
              ) : (
                <div className="flex flex-col gap-6">
                  {groupWork(activity.linear.issues, activity.linear.projects ?? []).map(
                    (group) => (
                      <InitiativeGroup key={group.initiative?.id ?? 'none'} {...group} />
                    )
                  )}
                </div>
              )}
            </>
          )}
        </Section>

        <Section
          title="Merged to main"
          source="last 14 days · local repos"
          count={member.github && activity ? activity.github.merged.length : null}
        >
          {!member.github ? (
            <Empty>No GitHub user linked. Edit the member to link one.</Empty>
          ) : !activity ? (
            <Empty>{refreshing ? 'Loading…' : 'Not loaded yet.'}</Empty>
          ) : (
            <>
              {activity.github.error && <Alert>{activity.github.error}</Alert>}
              {activity.github.merged.length === 0 && !activity.github.error ? (
                <Empty>No PRs merged into main in the last 14 days.</Empty>
              ) : (
                <ul className="flex flex-col">
                  {activity.github.merged.map((pr) => (
                    <PrRow key={pr.url} pr={pr} />
                  ))}
                </ul>
              )}
            </>
          )}
        </Section>
      </div>
    </div>
  )
}

function Section({
  title,
  source,
  count,
  children
}: {
  title: string
  source: string
  count: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="flex min-h-0 min-w-0 flex-col gap-2 overflow-auto px-6 py-4">
      <h3 className="flex items-baseline gap-2 text-sm font-medium">
        {title}
        <span className="text-xs font-normal text-muted-foreground">{source}</span>
        {count !== null && (
          <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
            {count}
          </span>
        )}
      </h3>
      {children}
    </section>
  )
}

function Empty({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
      {children}
    </p>
  )
}

type IssueProject = TeamLinearIssue['project']

/** Done or deployed (Linear's `completed` type). Older snapshots only held in-progress issues. */
function isDone(issue: TeamLinearIssue): boolean {
  return issue.state.type === 'completed'
}

/** "3 in progress · 12 done", leaving out a zero half. */
function issueCounts(issues: TeamLinearIssue[]): string {
  const done = issues.filter(isDone).length
  const open = issues.length - done
  return [open && `${open} in progress`, done && `${done} done`].filter(Boolean).join(' · ')
}

type ProjectWork = {
  project: IssueProject
  /** Set when the member leads or is a member of the project. */
  role: TeamMemberProject['role'] | null
  issues: TeamLinearIssue[]
}
type InitiativeWork = { initiative: TeamIssueInitiative | null; projects: ProjectWork[] }

const openCount = (issues: TeamLinearIssue[]): number => issues.filter((i) => !isDone(i)).length
const allIssues = (g: InitiativeWork): TeamLinearIssue[] => g.projects.flatMap((p) => p.issues)

/**
 * JTBD → project → issues. Projects come from the issues and from the projects the member leads
 * or belongs to, so a project with no issues still shows. Most in progress first; projects
 * outside any initiative go last.
 */
function groupWork(
  issues: TeamLinearIssue[],
  memberProjects: TeamMemberProject[]
): InitiativeWork[] {
  const projects = new Map<string, ProjectWork>()
  // The member's projects first: their data is the freshest for the project itself.
  for (const { role, ...project } of memberProjects) {
    projects.set(project.id, { project, role, issues: [] })
  }
  for (const issue of issues) {
    const key = issue.project?.id ?? ''
    const work = projects.get(key) ?? { project: issue.project, role: null, issues: [] }
    work.issues.push(issue)
    projects.set(key, work)
  }

  const initiatives = new Map<string, InitiativeWork>()
  for (const work of projects.values()) {
    const initiative = work.project?.initiative ?? null
    const key = initiative?.id ?? ''
    const group = initiatives.get(key) ?? { initiative, projects: [] }
    group.projects.push(work)
    initiatives.set(key, group)
  }

  for (const group of initiatives.values()) {
    group.projects.sort(
      (a, b) =>
        Number(!a.project) - Number(!b.project) ||
        openCount(b.issues) - openCount(a.issues) ||
        b.issues.length - a.issues.length ||
        Number(b.role === 'lead') - Number(a.role === 'lead') ||
        (a.project?.name ?? '').localeCompare(b.project?.name ?? '')
    )
  }
  return [...initiatives.values()].sort(
    (a, b) =>
      Number(!a.initiative) - Number(!b.initiative) ||
      openCount(allIssues(b)) - openCount(allIssues(a)) ||
      allIssues(b).length - allIssues(a).length ||
      b.projects.length - a.projects.length ||
      (a.initiative?.name ?? '').localeCompare(b.initiative?.name ?? '')
  )
}

function InitiativeGroup({ initiative, projects }: InitiativeWork): React.JSX.Element {
  const issues = projects.flatMap((p) => p.issues)
  const heading = (
    <>
      <Rocket
        className="size-4 shrink-0"
        style={{ color: initiative?.color ?? undefined }}
        aria-hidden
      />
      <span className="truncate">{initiative?.name ?? 'Other projects'}</span>
      <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
        {issueCounts(issues)}
      </span>
    </>
  )
  const headingClass =
    'flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-semibold outline-none'
  return (
    <div className="flex flex-col gap-1">
      {initiative ? (
        <button
          type="button"
          onClick={() => window.api.openExternal(initiative.url)}
          className={cn(headingClass, 'hover:bg-muted/40 focus-visible:bg-muted/60')}
        >
          {heading}
        </button>
      ) : (
        <div className={cn(headingClass, 'text-muted-foreground')}>{heading}</div>
      )}
      <div className="ml-4 flex flex-col gap-3 border-l pl-2">
        {projects.map((work) => (
          <ProjectGroup key={work.project?.id ?? 'none'} {...work} />
        ))}
      </div>
    </div>
  )
}

/** "In Progress · 80% done", for the hover on a project's hexagon. */
function projectStatus(project: IssueProject): string | null {
  if (!project) return null
  const parts = [
    project.status?.name,
    typeof project.progress === 'number' && `${Math.round(project.progress * 100)}% done`
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

/** A project's heading; collapsed by default, opened to see its issues. */
function ProjectGroup({ project, role, issues }: ProjectWork): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  // In progress first, then done, newest first.
  const sorted = [
    ...issues.filter((i) => !isDone(i)),
    ...issues
      .filter(isDone)
      .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
  ]
  const url = project?.url
  const status = projectStatus(project)
  return (
    <div className="flex flex-col">
      <div className="group flex items-center rounded-md hover:bg-muted/40">
        <button
          type="button"
          // Not disabled when empty: a disabled button gets no hover, so the status tooltip would go.
          onClick={() => issues.length && setExpanded((v) => !v)}
          aria-expanded={issues.length ? expanded : undefined}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-medium outline-none focus-visible:bg-muted/60',
            !project && 'text-muted-foreground'
          )}
        >
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform',
              expanded && 'rotate-90',
              !issues.length && 'invisible'
            )}
            aria-hidden
          />
          <span className="flex shrink-0" title={status ?? undefined}>
            <Hexagon
              className="size-4"
              style={{ color: project?.color ?? undefined }}
              aria-label={status ?? undefined}
              aria-hidden={!status}
            />
          </span>
          <span className="truncate">{project?.name ?? 'No project'}</span>
          {role === 'lead' && (
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground uppercase">
              Lead
            </span>
          )}
          <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
            {issues.length ? issueCounts(issues) : 'No issues'}
          </span>
        </button>
        {url && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="mr-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            aria-label="Open project in Linear"
            title="Open in Linear"
            onClick={() => window.api.openExternal(url)}
          >
            <ExternalLink />
          </Button>
        )}
      </div>
      {expanded && issues.length > 0 && (
        <ul className="flex flex-col pl-6">
          {sorted.map((issue) => (
            <IssueRow key={issue.id} issue={issue} />
          ))}
        </ul>
      )}
    </div>
  )
}

function IssueRow({ issue }: { issue: TeamLinearIssue }): React.JSX.Element {
  return (
    <li>
      <button
        type="button"
        onClick={() => window.api.openExternal(issue.url)}
        className="flex w-full items-center gap-3 rounded-md border-t px-2 py-2 text-left text-sm outline-none first:border-t-0 hover:bg-muted/40 focus-visible:bg-muted/60"
      >
        {isDone(issue) ? (
          <CircleCheck
            className="size-3.5 shrink-0"
            style={{ color: issue.state.color }}
            aria-label={issue.state.name}
          />
        ) : (
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: issue.state.color }}
            title={issue.state.name}
            aria-label={issue.state.name}
          />
        )}
        <span className="w-20 shrink-0 font-mono text-xs text-muted-foreground">
          {issue.identifier}
        </span>
        <span className={cn('min-w-0 flex-1 truncate', isDone(issue) && 'text-muted-foreground')}>
          {issue.title}
        </span>
        {issue.team && (
          <span className="flex shrink-0 items-center gap-1 text-xs" title={issue.team.name}>
            <TeamBadge team={issue.team} />
            {issue.team.key}
          </span>
        )}
        <span className="w-16 shrink-0 text-right text-xs">
          {isDone(issue) ? (
            <span
              className="text-muted-foreground"
              title={`${issue.state.name}${issue.completedAt ? ` ${new Date(issue.completedAt).toLocaleString()}` : ''}`}
            >
              {issue.completedAt ? relativeTime(issue.completedAt) : issue.state.name}
            </span>
          ) : (
            <PriorityLabel priority={issue.priority} />
          )}
        </span>
      </button>
    </li>
  )
}

function PrRow({ pr }: { pr: TeamMergedPr }): React.JSX.Element {
  const repo = pr.repository.split('/').pop() ?? pr.repository
  return (
    <li>
      <button
        type="button"
        onClick={() => window.api.openExternal(pr.url)}
        className="flex w-full items-center gap-3 rounded-md border-t px-2 py-2 text-left text-sm outline-none first:border-t-0 hover:bg-muted/40 focus-visible:bg-muted/60"
      >
        <GitMerge className="size-4 shrink-0 text-violet-400" aria-hidden />
        <span className="w-44 shrink-0 truncate font-mono text-xs text-muted-foreground">
          {repo}#{pr.number}
        </span>
        <span className="min-w-0 flex-1 truncate">{pr.title}</span>
        <span
          className="shrink-0 text-xs text-muted-foreground"
          title={new Date(pr.mergedAt).toLocaleString()}
        >
          {relativeTime(pr.mergedAt)}
        </span>
      </button>
    </li>
  )
}
