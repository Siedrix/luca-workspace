import { useEffect, useState } from 'react'
import { Check, CircleAlert, Download, Loader2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ipcErrorMessage } from '@/lib/errors'
import type { RemoteRepo } from '../../../shared/types'

type CloneStatus =
  | { state: 'pending' }
  | { state: 'cloning' }
  | { state: 'done' }
  | { state: 'failed'; error: string }

interface CloneReposProps {
  /** Called once a clone run ends, so the page can rescan the work folder. */
  onCloned: () => void
  onClose: () => void
  /** Tells the page a run is in progress, so it can keep the panel open. */
  onBusyChange?: (busy: boolean) => void
}

/** Lists the luca-edu repos missing from the work folder and clones the checked ones, one at a time. */
export function CloneRepos({
  onCloned,
  onClose,
  onBusyChange
}: CloneReposProps): React.JSX.Element {
  const [repos, setRepos] = useState<RemoteRepo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [statuses, setStatuses] = useState<Record<string, CloneStatus>>({})
  const [running, setRunning] = useState(false)

  useEffect(() => {
    let cancelled = false
    window.api
      .listMissingOrgRepos()
      .then((list) => {
        if (cancelled) return
        setRepos(list)
        setSelected(new Set(list.map((r) => r.name)))
      })
      .catch((err) => {
        if (!cancelled) setError(ipcErrorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    onBusyChange?.(running)
  }, [running, onBusyChange])

  const toggle = (name: string): void =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })

  // Repos already cloned in this panel can't be cloned again.
  const cloneable = (repos ?? []).filter((r) => statuses[r.name]?.state !== 'done')
  const toClone = cloneable.filter((r) => selected.has(r.name)).map((r) => r.name)

  const cloneAll = async (): Promise<void> => {
    if (toClone.length === 0) return
    setRunning(true)
    setStatuses((prev) => ({
      ...prev,
      ...Object.fromEntries(toClone.map((name) => [name, { state: 'pending' } as const]))
    }))
    for (const name of toClone) {
      setStatuses((prev) => ({ ...prev, [name]: { state: 'cloning' } }))
      try {
        await window.api.cloneOrgRepo(name)
        setStatuses((prev) => ({ ...prev, [name]: { state: 'done' } }))
        setSelected((prev) => {
          const next = new Set(prev)
          next.delete(name)
          return next
        })
      } catch (err) {
        setStatuses((prev) => ({
          ...prev,
          [name]: { state: 'failed', error: ipcErrorMessage(err) }
        }))
      }
    }
    setRunning(false)
    onCloned()
  }

  return (
    <div className="flex shrink-0 flex-col gap-3 rounded-lg border p-4">
      <div className="flex items-center gap-2">
        <Download className="size-4 shrink-0 text-muted-foreground" />
        <p className="flex-1 text-sm font-medium">Clone luca-edu repos</p>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          disabled={running}
          aria-label="Close"
        >
          <X />
        </Button>
      </div>

      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : repos === null ? (
        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Looking up repos on GitHub…
        </div>
      ) : repos.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          All non-archived luca-edu repos are already in this folder.
        </p>
      ) : (
        <>
          <div className="max-h-64 overflow-y-auto rounded-md border">
            <ul className="divide-y">
              {repos.map((repo) => (
                <RepoRow
                  key={repo.name}
                  repo={repo}
                  checked={selected.has(repo.name)}
                  status={statuses[repo.name]}
                  disabled={running || statuses[repo.name]?.state === 'done'}
                  onToggle={() => toggle(repo.name)}
                />
              ))}
            </ul>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={running}
              onClick={() => setSelected(new Set(cloneable.map((r) => r.name)))}
            >
              Select all
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={running}
              onClick={() => setSelected(new Set())}
            >
              Select none
            </Button>
            <div className="flex-1" />
            {!running && Object.keys(statuses).length > 0 && (
              <Button variant="outline" size="sm" onClick={onClose}>
                Close
              </Button>
            )}
            <Button size="sm" disabled={running || toClone.length === 0} onClick={cloneAll}>
              {running ? <Loader2 className="animate-spin" /> : <Download />}
              {running
                ? 'Cloning…'
                : `Clone ${toClone.length} ${toClone.length === 1 ? 'repo' : 'repos'}`}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

interface RepoRowProps {
  repo: RemoteRepo
  checked: boolean
  status: CloneStatus | undefined
  disabled: boolean
  onToggle: () => void
}

function RepoRow({ repo, checked, status, disabled, onToggle }: RepoRowProps): React.JSX.Element {
  const id = `clone-${repo.name}`
  return (
    <li className="flex items-start gap-3 px-3 py-2">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-primary disabled:opacity-50"
        checked={checked}
        disabled={disabled}
        onChange={onToggle}
      />
      <label htmlFor={id} className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">{repo.name}</span>
          {repo.isPrivate && <Badge variant="outline">private</Badge>}
        </span>
        {repo.description && (
          <span className="block truncate text-xs text-muted-foreground" title={repo.description}>
            {repo.description}
          </span>
        )}
        {status?.state === 'failed' && (
          <span className="block text-xs text-destructive">{status.error}</span>
        )}
      </label>
      <StatusIcon status={status} />
    </li>
  )
}

function StatusIcon({ status }: { status: CloneStatus | undefined }): React.JSX.Element | null {
  switch (status?.state) {
    case 'pending':
      return <span className="shrink-0 text-xs text-muted-foreground">Waiting</span>
    case 'cloning':
      return <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />
    case 'done':
      return <Check className="mt-0.5 size-4 shrink-0 text-green-600" />
    case 'failed':
      return <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
    default:
      return null
  }
}
