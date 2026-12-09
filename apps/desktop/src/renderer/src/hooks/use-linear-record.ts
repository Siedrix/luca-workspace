import { useEffect, useState } from 'react'
import { ipcErrorMessage } from '@/lib/errors'

/** Loads one Linear record by id; `reload` refetches. `data` is null until the first answer. */
export function useLinearRecord<T>(
  id: string,
  fetcher: (id: string) => Promise<T>
): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [nonce, setNonce] = useState(0)
  const query = `${id}|${nonce}`
  const [result, setResult] = useState<{ query: string; data: T | null; error: string | null }>({
    query: '',
    data: null,
    error: null
  })

  useEffect(() => {
    let live = true
    fetcher(id)
      .then((data) => live && setResult({ query, data, error: null }))
      .catch(
        (err) =>
          live &&
          setResult((prev) => ({
            query,
            // Keep what's on screen when only a refresh failed.
            data: prev.query.startsWith(`${id}|`) ? prev.data : null,
            error: ipcErrorMessage(err)
          }))
      )
    return () => {
      live = false
    }
  }, [id, query, fetcher])

  const sameRecord = result.query.startsWith(`${id}|`)
  return {
    data: sameRecord ? result.data : null,
    error: result.query === query ? result.error : null,
    loading: result.query !== query,
    reload: () => setNonce((n) => n + 1)
  }
}
