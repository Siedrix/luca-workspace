import { useCallback, useEffect, useState } from 'react'
import { onPlanChanged, onPlannerDone } from '@/hooks/use-session-chat'
import { ipcErrorMessage } from '@/lib/errors'
import type { Session } from '../../../shared/types'

/**
 * Sessions for the saved work folder. Re-reads on window focus, so a phase another window
 * changed shows up without guessing.
 */
export function useSessions(): {
  sessions: Session[]
  loading: boolean
  error: string | null
  reload: () => Promise<void>
} {
  const [sessions, setSessions] = useState<Session[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setSessions(await window.api.listSessions())
      setError(null)
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load from IPC
    void reload()
    const onFocus = (): void => void reload()
    window.addEventListener('focus', onFocus)
    // A turn may have linked a plan and renamed the session.
    const offDone = onPlannerDone(() => void reload())
    const offPlan = onPlanChanged(() => void reload())
    return () => {
      window.removeEventListener('focus', onFocus)
      offDone()
      offPlan()
    }
  }, [reload])

  return { sessions, loading, error, reload }
}
