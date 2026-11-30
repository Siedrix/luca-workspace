import { useState } from 'react'
import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  CirclePause,
  TriangleAlert
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type {
  LinearHealth,
  LinearInitiativeStatus,
  LinearProject,
  LinearTeam,
  LinearUser
} from '../../../../shared/types'

/** Small pieces shared by the Linear home and its detail views. */

export function Alert({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
      <p>{children}</p>
    </div>
  )
}

const STATUS_STYLE: Record<LinearInitiativeStatus, { icon: typeof Circle; className: string }> = {
  Proposed: { icon: CircleDashed, className: 'text-muted-foreground' },
  Planned: { icon: Circle, className: 'text-muted-foreground' },
  Active: { icon: CircleDot, className: 'text-amber-400' },
  Completed: { icon: CircleCheck, className: 'text-violet-400' },
  Canceled: { icon: CircleX, className: 'text-muted-foreground' }
}

export function StatusLabel({ status }: { status: LinearInitiativeStatus }): React.JSX.Element {
  const { icon: Icon, className } = STATUS_STYLE[status]
  return (
    <span className="flex items-center gap-1.5">
      <Icon className={cn('size-4', className)} aria-hidden />
      {status}
    </span>
  )
}

const PRIORITIES = ['No priority', 'Urgent', 'High', 'Medium', 'Low']

export function PriorityLabel({ priority }: { priority: number }): React.JSX.Element {
  if (!priority)
    return (
      <span className="text-muted-foreground" title="No priority">
        ---
      </span>
    )
  return (
    <span className={cn(priority === 1 && 'text-orange-400')}>{PRIORITIES[priority] ?? '—'}</span>
  )
}

const HEALTH: Record<LinearHealth, { label: string; className: string }> = {
  onTrack: { label: 'On track', className: 'bg-emerald-500' },
  atRisk: { label: 'At risk', className: 'bg-amber-400' },
  offTrack: { label: 'Off track', className: 'bg-red-500' }
}

export function HealthIcon({
  health,
  withLabel = false
}: {
  health: LinearHealth | null
  /** Also write the health out, for detail panels. */
  withLabel?: boolean
}): React.JSX.Element {
  if (!health) {
    return withLabel ? (
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <CircleDashed className="size-4 text-muted-foreground/60" aria-hidden />
        No updates
      </span>
    ) : (
      <CircleDashed className="size-4 text-muted-foreground/60" aria-label="No updates" />
    )
  }
  const { label, className } = HEALTH[health]
  const dot = (
    <span
      title={label}
      aria-label={withLabel ? undefined : label}
      className={cn('block size-3 shrink-0 rounded-full', className)}
    />
  )
  return withLabel ? (
    <span className="flex items-center gap-1.5">
      {dot}
      {label}
    </span>
  ) : (
    dot
  )
}

export function Avatar({ user }: { user: LinearUser }): React.JSX.Element {
  const [broken, setBroken] = useState(false)
  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  return user.avatarUrl && !broken ? (
    <img
      src={user.avatarUrl}
      alt={user.name}
      title={user.name}
      onError={() => setBroken(true)}
      className="size-6 rounded-full object-cover"
    />
  ) : (
    <span
      title={user.name}
      className="flex size-6 items-center justify-center rounded-full bg-sky-600 text-[10px] font-medium text-white"
    >
      {initials}
    </span>
  )
}

export function TeamBadge({ team }: { team: LinearTeam }): React.JSX.Element {
  return (
    <span
      className="flex size-4 items-center justify-center rounded text-[9px] font-semibold text-white"
      style={{ backgroundColor: team.color ?? '#6b7280' }}
      aria-hidden
    >
      {team.name[0]?.toUpperCase()}
    </span>
  )
}

/** A project's status, drawn from its type and the team's color for it. */
const PROJECT_STATUS_ICON: Record<string, typeof Circle> = {
  backlog: CircleDashed,
  planned: Circle,
  started: CircleDot,
  paused: CirclePause,
  completed: CircleCheck,
  canceled: CircleX
}

export function ProjectStatusLabel({
  status,
  iconOnly = false
}: {
  status: LinearProject['status']
  iconOnly?: boolean
}): React.JSX.Element {
  if (!status) return <span className="text-muted-foreground">—</span>
  const Icon = PROJECT_STATUS_ICON[status.type] ?? Circle
  return (
    <span
      className={cn('flex items-center gap-1.5', iconOnly ? 'shrink-0' : 'min-w-0')}
      title={status.name}
    >
      <Icon className="size-4 shrink-0" style={{ color: status.color }} aria-hidden />
      {!iconOnly && <span className="truncate">{status.name}</span>}
    </span>
  )
}

/** Progress from 0 to 1 as a ring and a percentage. */
export function Progress({ value }: { value: number }): React.JSX.Element {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100)
  const r = 6
  const c = 2 * Math.PI * r
  return (
    <span className="flex items-center gap-1.5 tabular-nums">
      <svg viewBox="0 0 16 16" className="size-4 -rotate-90" aria-hidden>
        <circle cx="8" cy="8" r={r} fill="none" strokeWidth="2" className="stroke-muted" />
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          strokeWidth="2"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          strokeLinecap="round"
          className="stroke-indigo-400"
        />
      </svg>
      {pct}%
    </span>
  )
}

/** A label and value in a detail view's side panel. */
export function Property({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] items-center gap-2 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export function UserLabel({ user }: { user: LinearUser | null }): React.JSX.Element {
  if (!user) return <span className="text-muted-foreground">—</span>
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar user={user} />
      <span className="truncate">{user.name}</span>
    </span>
  )
}

/** Shown while a detail view loads. */
export function Loading(): React.JSX.Element {
  return <p className="p-8 text-sm text-muted-foreground">Loading…</p>
}
