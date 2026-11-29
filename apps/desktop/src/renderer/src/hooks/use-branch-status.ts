import { useCallback, useEffect, useRef, useState } from 'react'
import { ipcErrorMessage } from '@/lib/errors'
import type { BranchStatus } from '../../../shared/types'

const POLL_MS = 5_000

/**
 * The session branch's commits and uncommitted files, re-read every few seconds while the window
 * has focus (the builder keeps committing) and on demand. `refresh(true)` also fetches origin.
 */
export function useBranchStatus(
  sessionId: string,
  /** Changes when the branch moves, so the status is re-read from the right place. */
  phase: string
): {
  status: BranchStatus | null
  error: string | null
  refreshing: boolean
  refresh: (fetch?: boolean) => Promise<void>
} {
  const [state, setState] = useState<{
    key: string
    status: BranchStatus | null
    error: string | null
  } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const key = `${sessionId}:${phase}`
  const keyRef = useRef(key)
  keyRef.current = key

  const refresh = useCallback(
    async (fetch = false): Promise<void> => {
      const forKey = key
      if (fetch) setRefreshing(true)
      try {
        const status = await window.api.branchStatus(sessionId, fetch)
        if (keyRef.current === forKey) setState({ key: forKey, status, error: null })
      } catch (err) {
        if (keyRef.current === forKey) {
          setState((prev) => ({
            key: forKey,
            status: prev?.key === forKey ? prev.status : null,
            error: ipcErrorMessage(err)
          }))
        }
      } finally {
        if (fetch) setRefreshing(false)
      }
    },
    [key, sessionId]
  )

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => {
      if (document.hasFocus()) void refresh()
    }, POLL_MS)
    const onFocus = (): void => void refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh])

  const fresh = state?.key === key ? state : null
  return { status: fresh?.status ?? null, error: fresh?.error ?? null, refreshing, refresh }
}
