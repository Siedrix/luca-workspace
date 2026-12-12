import { useState } from 'react'
import {
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleHelp,
  CircleX
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Avatar, PriorityLabel, TeamBadge } from '@/components/linear/bits'
import type { LinearProjectIssue, LinearTeam, LinearUser } from '../../../../shared/types'

/** An issue's workflow state, drawn from its type and the team's color for it. */
const STATE_ICON: Record<string, typeof Circle> = {
  triage: CircleHelp,
  backlog: CircleDashed,
  unstarted: Circle,
  started: CircleDot,
  completed: CircleCheck,
  canceled: CircleX
}

export function IssueStateIcon({
  state
}: {
  state: { name: string; type: string; color: string }
}): React.JSX.Element {
  const Icon = STATE_ICON[state.type] ?? Circle
  return (
    <span title={state.name} className="shrink-0">
      <Icon className="size-4" style={{ color: state.color }} aria-label={state.name} />
    </span>
  )
}

/** The fields an issue row needs; the extras show only when given. */
export interface IssueRowIssue {
  identifier: string
  title: string
  url: string
  priority: number
  state: { name: string; type: string; color: string }
  team: LinearTeam | null
  /** The project's name, for lists that span projects. */
  projectName?: string | null
  /** Pass `null` to show an empty assignee slot; leave out to hide the column. */
  assignee?: LinearUser | null
}

/** One issue: state, identifier, title, team, priority. Opens the issue in Linear. */
export function IssueRow({ issue }: { issue: IssueRowIssue }): React.JSX.Element {
  const open = (): void => {
    window.api.openExternal(issue.url).catch(() => undefined)
  }
  return (
    <li
      role="link"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          open()
        }
      }}
      className="flex cursor-pointer items-center gap-3 border-t px-1 py-2 text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted/50"
    >
      <IssueStateIcon state={issue.state} />
      <span className="w-20 shrink-0 truncate font-mono text-xs text-muted-foreground">
        {issue.identifier}
      </span>
      <span className="min-w-0 flex-1 truncate">{issue.title}</span>
      {issue.projectName && (
        <span className="hidden max-w-40 truncate text-muted-foreground sm:block">
          {issue.projectName}
        </span>
      )}
      {issue.team && (
        <span
          className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
          title={issue.team.name}
        >
          <TeamBadge team={issue.team} />
          {issue.team.key}
        </span>
      )}
      <span className="w-16 shrink-0 text-xs">
        <PriorityLabel priority={issue.priority} />
      </span>
      {issue.assignee !== undefined && (
        <span className="flex w-6 shrink-0 justify-center">
          {issue.assignee ? (
            <Avatar user={issue.assignee} />
          ) : (
            <span className="text-muted-foreground" title="Unassigned">
              —
            </span>
          )}
        </span>
      )}
    </li>
  )
}

/** State types whose groups start collapsed. */
const COLLAPSED_TYPES = new Set(['completed', 'canceled'])

interface IssueGroup {
  name: string
  state: LinearProjectIssue['state']
  issues: LinearProjectIssue[]
}

/** Groups already-sorted issues by state name, keeping their order. */
function groupByState(issues: LinearProjectIssue[]): IssueGroup[] {
  const groups = new Map<string, IssueGroup>()
  for (const issue of issues) {
    let g = groups.get(issue.state.name)
    if (!g) {
      g = { name: issue.state.name, state: issue.state, issues: [] }
      groups.set(issue.state.name, g)
    }
    g.issues.push(issue)
  }
  return [...groups.values()]
}

/** A project's issues, grouped by workflow state the way Linear lists them. */
export function GroupedIssueList({ issues }: { issues: LinearProjectIssue[] }): React.JSX.Element {
  // Only toggled groups are stored, so groups appearing after a reload get their default.
  const [toggled, setToggled] = useState<Set<string>>(() => new Set())
  const groups = groupByState(issues)

  if (!issues.length)
    return <p className="text-sm text-muted-foreground">No issues in this project yet.</p>

  return (
    <div className="flex flex-col gap-3">
      {groups.map((g) => {
        const collapsed = COLLAPSED_TYPES.has(g.state.type) !== toggled.has(g.name)
        return (
          <div key={g.name} className="flex flex-col">
            <button
              type="button"
              aria-expanded={!collapsed}
              onClick={() =>
                setToggled((prev) => {
                  const next = new Set(prev)
                  if (!next.delete(g.name)) next.add(g.name)
                  return next
                })
              }
              className="flex items-center gap-2 rounded-md px-1 py-1.5 text-left text-sm font-medium hover:bg-muted/50"
            >
              <ChevronRight
                className={cn(
                  'size-3.5 text-muted-foreground transition-transform',
                  !collapsed && 'rotate-90'
                )}
                aria-hidden
              />
              <IssueStateIcon state={g.state} />
              {g.name}
              <span className="font-normal text-muted-foreground tabular-nums">
                {g.issues.length}
              </span>
            </button>
            {!collapsed && (
              <ul className="flex flex-col">
                {g.issues.map((issue) => (
                  <IssueRow key={issue.id} issue={issue} />
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}
