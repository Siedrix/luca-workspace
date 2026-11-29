import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Loader2, Rocket } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ipcErrorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/time'
import type { Session } from '../../../../shared/types'

/**
 * Header button for a moved session: pushes its branch, opens its PR into main if it has none,
 * then merges it into `qa` and pushes `qa`, which deploys the QA environment.
 */
export function PushToQa({
  session,
  onPushed
}: {
  session: Session
  onPushed: () => Promise<void>
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [pushing, setPushing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  // Close on a click outside or Escape, unless a push is running.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!pushing && !boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !pushing) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, pushing])

  const push = async (): Promise<void> => {
    if (pushing) return
    setPushing(true)
    setError(null)
    try {
      await window.api.pushToQa(session.id)
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setPushing(false)
    }
    // Re-read either way: the PR may exist even if the qa merge failed.
    await onPushed()
  }

  return (
    <div ref={boxRef} className="relative">
      <Button variant="outline" size="sm" onClick={() => setOpen((v) => !v)}>
        <Rocket /> Push to QA
      </Button>
      {open && (
        <div className="absolute top-full right-0 z-20 mt-2 flex w-96 flex-col gap-3 rounded-xl border bg-popover p-4 text-sm shadow-lg">
          <div>
            <p className="font-medium">Push to the QA environment</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Pushes <code className="font-mono">{session.branch}</code>, opens its pull request
              into main if it has none, then merges it into <code className="font-mono">qa</code>{' '}
              and pushes <code className="font-mono">qa</code>, which deploys QA. Only committed
              work goes; your checkout isn&apos;t switched.
            </p>
          </div>
          {(session.prUrl || session.qaPushedAt) && (
            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
              {session.prUrl && (
                <a
                  href={session.prUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 text-foreground underline-offset-2 hover:underline"
                >
                  <ExternalLink className="size-3" /> {session.prUrl.replace(/^https:\/\//, '')}
                </a>
              )}
              {session.qaPushedAt && (
                <span>
                  Last pushed to QA {relativeTime(session.qaPushedAt)}
                  {session.qaCommit && (
                    <>
                      {' '}
                      at <code className="font-mono">{session.qaCommit.slice(0, 7)}</code>
                    </>
                  )}
                </span>
              )}
            </div>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pushing}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button size="sm" disabled={pushing} onClick={() => void push()}>
              {pushing ? <Loader2 className="animate-spin" /> : <Rocket />}
              {pushing ? 'Pushing…' : session.qaPushedAt ? 'Push again' : 'Push to QA'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
