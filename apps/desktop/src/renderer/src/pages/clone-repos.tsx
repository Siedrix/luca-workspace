import { useEffect, useState } from 'react'
import { ArrowLeft, Check, CircleAlert, Download, Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ipcErrorMessage } from '@/lib/errors'
import type { RemoteRepo } from '../../../shared/types'

type CloneStatus =
  | { state: 'pending' }
  | { state: 'cloning' }
  | { state: 'done' }
  | { state: 'failed'; error: string }

interface CloneReposProps {
  workspacePath: string
  /** Called once a clone run ends, so the Repos list can rescan the work folder. */
  onCloned: () => void
  /** Back to the Repos list. Disabled while a run is in progress. */
  onBack: () => void
}

/**
 * A full page under Repos: lists the luca-edu repos missing from the work folder and clones the
 * checked ones, one at a time.
 */
export function CloneRepos({
  workspacePath,
  onCloned,
  onBack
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

  const total = repos?.length ?? 0

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-4 p-8">
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          onClick={onBack}
          disabled={running}
          aria-label="Back to repositories"
        >
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold">Clone luca-edu repos</h1>
            {repos && repos.length > 0 && <Badge variant="secondary">{total}</Badge>}
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground" title={workspacePath}>
            Into {workspacePath}
          </p>
        </div>
        {repos && repos.length > 0 && (
          <Button disabled={running || toClone.length === 0} onClick={cloneAll}>
            {running ? <Loader2 className="animate-spin" /> : <Download />}
            {running
              ? 'Cloning…'
              : `Clone ${toClone.length} ${toClone.length === 1 ? 'repo' : 'repos'}`}
          </Button>
        )}
      </div>

      {error ? (
        <p className="py-8 text-center text-sm text-destructive">{error}</p>
      ) : repos === null ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Looking up repos on GitHub…
        </div>
      ) : repos.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          All non-archived luca-edu repos are already in this folder.
        </p>
      ) : (
        <>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>
              {toClone.length} of {cloneable.length} selected
            </span>
            <div className="flex-1" />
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
          </div>
          <ScrollArea className="min-h-0 flex-1 rounded-lg border">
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
          </ScrollArea>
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
    <li className="flex items-start gap-3 px-4 py-3">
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
