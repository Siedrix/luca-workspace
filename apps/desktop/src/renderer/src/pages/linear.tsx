import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Hexagon, Plus, RefreshCw, Rocket, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LinearKeyForm } from '@/components/linear/linear-key-form'
import { InitiativeDetail } from '@/components/linear/initiative-detail'
import { ProjectDetail } from '@/components/linear/project-detail'
import {
  Alert,
  Avatar,
  HealthIcon,
  PriorityLabel,
  StatusLabel,
  TeamBadge
} from '@/components/linear/bits'
import { ipcErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { formatTarget } from '@/lib/linear'
import type {
  LinearInitiative,
  LinearInitiativeStatus,
  LinearStatus,
  LinearTeam
} from '../../../shared/types'

type Tab = 'active' | 'planned' | 'all'

const TABS: { id: Tab; label: string; statuses: LinearInitiativeStatus[] | null }[] = [
  { id: 'active', label: 'Active', statuses: ['Active'] },
  { id: 'planned', label: 'Planned', statuses: ['Planned'] },
  { id: 'all', label: 'All initiatives', statuses: null }
]

const TAB_KEY = 'linear.tab'
/** The tab always opens on this lead team; another pick lasts until the tab is left. */
const DEFAULT_TEAM_KEY = 'LUC2'

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function remember(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Remembering filters is a convenience; ignore storage failures.
  }
}

/** The Linear home: the workspace's initiatives, filtered by lead team. */
export function Linear(): React.JSX.Element {
  const [status, setStatus] = useState<LinearStatus | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)

  useEffect(() => {
    window.api
      .linearStatus()
      .then(setStatus)
      .catch((err) => setStatusError(ipcErrorMessage(err)))
  }, [])

  if (statusError) {
    return (
      <Centered>
        <Alert>{statusError}</Alert>
        <ConnectCard
          status={{ connected: false }}
          onChange={(s) => (setStatus(s), setStatusError(null))}
        />
      </Centered>
    )
  }
  if (!status)
    return (
      <Centered>
        <p className="text-sm text-muted-foreground">Loading…</p>
      </Centered>
    )
  if (!status.connected) {
    return (
      <Centered>
        <ConnectCard status={status} onChange={setStatus} />
      </Centered>
    )
  }
  return <LinearBrowser urlKey={status.urlKey} />
}

function Centered({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-4 p-8">
      {children}
    </div>
  )
}

function ConnectCard({
  status,
  onChange
}: {
  status: LinearStatus
  onChange: (s: LinearStatus) => void
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-4 rounded-xl p-6 ring-1 ring-foreground/10">
      <h1 className="text-lg font-semibold">Connect Linear</h1>
      <LinearKeyForm status={status} onChange={onChange} />
    </div>
  )
}

type Route =
  | { kind: 'list' }
  | { kind: 'initiative'; id: string }
  | {
      kind: 'project'
      id: string
      name: string
      /** Where it was opened from; Back returns there. */
      initiative: { id: string; name: string } | null
    }

/**
 * Initiatives list → initiative → project. The list stays mounted while a detail is open, so
 * coming back keeps its tab, filter and scroll.
 */
function LinearBrowser({ urlKey }: { urlKey: string }): React.JSX.Element {
  const [route, setRoute] = useState<Route>({ kind: 'list' })
  const home = (): void => setRoute({ kind: 'list' })
  const openInitiative = (id: string): void => setRoute({ kind: 'initiative', id })

  return (
    <>
      <div className={cn('flex min-h-0 flex-1 flex-col', route.kind !== 'list' && 'hidden')}>
        <Initiatives urlKey={urlKey} onOpen={openInitiative} />
      </div>
      {route.kind === 'initiative' && (
        <InitiativeDetail
          key={route.id}
          id={route.id}
          onBack={home}
          onOpenProject={(project, initiative) =>
            setRoute({ kind: 'project', id: project.id, name: project.name, initiative })
          }
        />
      )}
      {route.kind === 'project' && (
        <ProjectDetail
          key={route.id}
          id={route.id}
          name={route.name}
          initiative={route.initiative}
          onHome={home}
          onBack={() => (route.initiative ? openInitiative(route.initiative.id) : home())}
          onOpenInitiative={openInitiative}
        />
      )}
    </>
  )
}

function Initiatives({
  urlKey,
  onOpen
}: {
  urlKey: string
  onOpen: (id: string) => void
}): React.JSX.Element {
  const [tab, setTab] = useState<Tab>(() => {
    const t = stored(TAB_KEY)
    return t === 'planned' || t === 'all' ? t : 'active'
  })
  // undefined: nothing chosen yet, so wait for teams and use DEFAULT_TEAM_KEY. null: all teams.
  const [teamId, setTeamId] = useState<string | null | undefined>(undefined)
  const [teams, setTeams] = useState<LinearTeam[]>([])
  const [reload, setReload] = useState(0)
  // The last answer and the query it answers; loading is "the current query has no answer yet".
  const [result, setResult] = useState<{
    query: string
    rows: LinearInitiative[] | null
    error: string | null
  }>({ query: '', rows: null, error: null })
  const query = `${tab}|${teamId === undefined ? '?' : (teamId ?? '')}|${reload}`
  const loading = result.query !== query
  const rows = result.rows
  const error = loading ? null : result.error

  useEffect(() => {
    window.api
      .listLinearTeams()
      .then((list) => {
        setTeams(list)
        setTeamId((current) =>
          current === undefined
            ? (list.find((t) => t.key === DEFAULT_TEAM_KEY)?.id ?? null)
            : current
        )
      })
      .catch(() => {
        setTeams([])
        setTeamId((current) => (current === undefined ? null : current))
      })
  }, [])

  useEffect(() => {
    // Wait until the default team is known, so the first request is already filtered.
    if (teamId === undefined) return
    let live = true
    const statuses = TABS.find((t) => t.id === tab)?.statuses ?? null
    window.api
      .listLinearInitiatives({ leadTeamId: teamId, statuses })
      .then((r) => live && setResult({ query, rows: r, error: null }))
      .catch(
        (err) =>
          live && setResult((prev) => ({ query, rows: prev.rows, error: ipcErrorMessage(err) }))
      )
    return () => {
      live = false
    }
  }, [query, tab, teamId])

  const changeTab = (next: Tab): void => {
    setTab(next)
    remember(TAB_KEY, next)
  }
  const changeTeam = useCallback((next: string | null): void => {
    setTeamId(next)
  }, [])

  const team = teams.find((t) => t.id === teamId) ?? null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-6 py-3">
        <h1 className="text-sm font-medium">Initiatives</h1>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Refresh"
            onClick={() => setReload((k) => k + 1)}
            disabled={loading}
          >
            <RefreshCw className={cn(loading && 'animate-spin')} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => window.api.openExternal(`https://linear.app/${urlKey}/initiatives`)}
          >
            <ExternalLink /> Open in Linear
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 px-6 pt-4">
        <div className="flex items-center gap-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => changeTab(t.id)}
              aria-pressed={tab === t.id}
              className={cn(
                'h-8 rounded-lg border px-3 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                tab === t.id
                  ? 'bg-muted text-foreground'
                  : 'border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2">
          {team || teamId ? (
            <div className="flex h-7 items-center overflow-hidden rounded-md border text-sm">
              <span className="px-2">Lead team</span>
              <span className="border-x px-2 text-muted-foreground">is</span>
              <TeamSelect teams={teams} value={teamId ?? null} onChange={changeTeam} />
              <button
                type="button"
                aria-label="Remove filter"
                className="flex h-full items-center px-1.5 text-muted-foreground hover:text-foreground"
                onClick={() => changeTeam(null)}
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <label className="flex h-7 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <Plus className="size-3.5" />
              <select
                className="cursor-pointer bg-transparent outline-none"
                value=""
                onChange={(e) => changeTeam(e.target.value || null)}
              >
                <option value="">Filter by lead team</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {teamId && (
            <button
              type="button"
              className="ml-auto text-sm text-muted-foreground hover:text-foreground"
              onClick={() => changeTeam(null)}
            >
              Clear
            </button>
          )}
        </div>
        {error && <Alert>{error}</Alert>}
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-6 pb-6">
        <table className="w-full min-w-[960px] table-fixed border-separate border-spacing-0 text-sm">
          <colgroup>
            <col />
            <col className="w-28" />
            <col className="w-20" />
            <col className="w-16" />
            <col className="w-28" />
            <col className="w-24" />
            <col className="w-24" />
            <col className="w-16" />
            <col className="w-28" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-background text-left text-xs text-muted-foreground">
            <tr>
              {[
                'Name',
                'Status',
                'Priority',
                'Owner',
                'Lead team',
                'Target',
                'Projects',
                'Health',
                'Active projects'
              ].map((h) => (
                <th key={h} className="py-3 pr-3 font-normal first:pl-9">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows?.map((r) => (
              <Row key={r.id} row={r} onOpen={onOpen} />
            ))}
            {rows && rows.length === 0 && !loading && (
              <tr>
                <td colSpan={9} className="py-12 text-center text-muted-foreground">
                  No initiatives match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function TeamSelect({
  teams,
  value,
  onChange
}: {
  teams: LinearTeam[]
  value: string | null
  onChange: (id: string | null) => void
}): React.JSX.Element {
  const team = teams.find((t) => t.id === value)
  return (
    <label className="flex h-full items-center gap-1.5 px-2">
      {team && <TeamBadge team={team} />}
      <select
        className="cursor-pointer bg-transparent outline-none"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
      >
        {!team && <option value={value ?? ''}>Loading…</option>}
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  )
}

function Row({
  row,
  onOpen
}: {
  row: LinearInitiative
  onOpen: (id: string) => void
}): React.JSX.Element {
  const open = (): void => onOpen(row.id)
  return (
    <tr
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => e.key === 'Enter' && open()}
      className="group cursor-pointer outline-none hover:bg-muted/40 focus-visible:bg-muted/60"
    >
      <Cell>
        <div className="flex items-center gap-3">
          <Rocket
            className="size-4 shrink-0"
            style={{ color: row.color ?? undefined }}
            aria-hidden
          />
          <div className="min-w-0">
            <p className="truncate font-medium">{row.name}</p>
            {row.description && <p className="truncate text-muted-foreground">{row.description}</p>}
          </div>
        </div>
      </Cell>
      <Cell>
        <StatusLabel status={row.status} />
      </Cell>
      <Cell>
        <PriorityLabel priority={row.priority} />
      </Cell>
      <Cell>
        {row.owner ? <Avatar user={row.owner} /> : <span className="text-muted-foreground">—</span>}
      </Cell>
      <Cell>
        {row.leadTeam ? (
          <span className="flex items-center gap-1.5">
            <TeamBadge team={row.leadTeam} />
            {row.leadTeam.key}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </Cell>
      <Cell>
        <span className={cn(!row.targetDate && 'text-muted-foreground')}>
          {formatTarget(row.targetDate)}
        </span>
      </Cell>
      <Cell>
        <span className="flex items-center gap-1.5 tabular-nums">
          <Hexagon className="size-4 text-indigo-400" aria-hidden />
          {row.completedProjectCount} / {row.projectCount}
        </span>
      </Cell>
      <Cell>
        <HealthIcon health={row.health} />
      </Cell>
      <Cell>
        <span className="flex items-center gap-1.5 tabular-nums">
          <span className="size-2 rounded-full bg-muted-foreground" aria-hidden />
          {row.activeProjectCount}
        </span>
      </Cell>
    </tr>
  )
}

function Cell({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <td className="border-t py-3 pr-3 align-middle first:pl-3">{children}</td>
}
