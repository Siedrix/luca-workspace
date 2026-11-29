import { useEffect, useState } from 'react'
import { onPlanChanged } from '@/hooks/use-session-chat'

interface PlanFile {
  path: string
  content: string
}

/**
 * Reads a plan from docs/plans and re-reads it every time the planner writes to it, so an open
 * artifact panel follows the plan live.
 */
export function usePlan(
  sessionId: string,
  path: string | null
): { plan: PlanFile | null; loading: boolean } {
  const [state, setState] = useState<{ key: string; plan: PlanFile | null } | null>(null)
  const key = `${sessionId}:${path}`

  useEffect(() => {
    if (!path) return
    let cancelled = false
    const load = (): void => {
      window.api
        .readPlan(sessionId, path)
        .then((plan) => !cancelled && setState({ key, plan }))
        .catch(() => !cancelled && setState({ key, plan: null }))
    }
    load()
    const off = onPlanChanged((id, changed) => {
      if (id === sessionId && changed === path) load()
    })
    window.addEventListener('focus', load)
    return () => {
      cancelled = true
      off()
      window.removeEventListener('focus', load)
    }
  }, [key, sessionId, path])

  const fresh = state?.key === key ? state : null
  return { plan: fresh?.plan ?? null, loading: Boolean(path) && !fresh }
}
