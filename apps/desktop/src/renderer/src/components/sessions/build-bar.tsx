import { useEffect, useMemo, useState } from 'react'
import { Hammer, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usePlan } from '@/hooks/use-plan'
import { ipcErrorMessage } from '@/lib/errors'
import type { GitRepo, Session } from '../../../../shared/types'

/** The repo the plan names most often, as a starting pick. */
function suggestRepo(repos: GitRepo[], plan: string | undefined): string | null {
  if (!plan || repos.length === 0) return repos[0]?.name ?? null
  const text = plan.toLowerCase()
  let best: string | null = null
  let bestCount = 0
  for (const repo of repos) {
    const name = repo.name.toLowerCase()
    let count = 0
    for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + name.length)) count++
    if (count > bestCount) {
      best = repo.name
      bestCount = count
    }
  }
  return best ?? repos[0].name
}

/**
 * Shown to the right of the planning chat once there is a plan: pick one repo and start building. Building
 * cuts `session/<id8>` from the repo's latest main in a worktree and opens Claude Code on it.
 * One repo for now; plans that span several repos come later.
 */
export function BuildBar({
  session,
  plannerRunning,
  onStarted
}: {
  session: Session
  plannerRunning: boolean
  onStarted: () => Promise<void>
}): React.JSX.Element {
  const [repos, setRepos] = useState<GitRepo[] | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { plan } = usePlan(session.id, session.planPath)

  useEffect(() => {
    let cancelled = false
    window.api
      .getSettings()
      .then((s) => (s.workspacePath ? window.api.scanWorkspace(s.workspacePath) : null))
      .then((scan) => !cancelled && setRepos(scan?.repos ?? []))
      .catch((err) => {
        if (cancelled) return
        setRepos([])
        setError(ipcErrorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const suggested = useMemo(() => suggestRepo(repos ?? [], plan?.content), [repos, plan?.content])
  const repo = picked ?? suggested

  const start = async (): Promise<void> => {
    if (!repo) return
    setStarting(true)
    setError(null)
    try {
      await window.api.startBuild({ sessionId: session.id, repo })
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setStarting(false)
    }
    // Re-read either way: on a lost race another window already moved it to building.
    await onStarted()
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-start gap-2.5">
        <Hammer className="mt-0.5 size-4 shrink-0 text-amber-500" />
        <p className="min-w-0 text-sm">
          <span className="font-medium">Plan ready?</span>{' '}
          <span className="text-muted-foreground">Build it in one repo.</span>
        </p>
      </div>
      <select
        aria-label="Repo to build in"
        value={repo ?? ''}
        onChange={(e) => setPicked(e.target.value)}
        disabled={!repos || repos.length === 0 || starting}
        className="h-8 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:border-ring"
      >
        {!repos && <option value="">Loading repos…</option>}
        {repos?.length === 0 && <option value="">No repos in the work folder</option>}
        {repos?.map((r) => (
          <option key={r.name} value={r.name}>
            {r.name}
          </option>
        ))}
      </select>
      <Button
        size="sm"
        className="w-full"
        onClick={() => void start()}
        disabled={!repo || starting || plannerRunning}
        title={plannerRunning ? 'Wait for the planner to finish' : undefined}
      >
        {starting ? <Loader2 className="animate-spin" /> : <Hammer />}
        {starting ? 'Creating branch…' : 'Start building'}
      </Button>
      <p className="text-xs text-muted-foreground">
        Creates <code className="font-mono break-all">{session.branch}</code> from the latest main
        of the repo and opens Claude Code on it. The plan can&apos;t be changed after this.
      </p>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
