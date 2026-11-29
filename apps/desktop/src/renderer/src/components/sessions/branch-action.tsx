import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ipcErrorMessage } from '@/lib/errors'

/**
 * A header button that opens a small confirm popover and runs a git action for the session
 * (open its PR, push it to QA). The popover stays open while the action runs and shows its error.
 */
export function BranchAction({
  icon,
  label,
  title,
  description,
  details,
  warnings,
  confirmLabel,
  runningLabel,
  run,
  onDone
}: {
  icon: React.ReactNode
  label: string
  title: string
  description: React.ReactNode
  details?: React.ReactNode
  /** What the branch would leave behind (uncommitted files, commits origin is missing). */
  warnings?: string[]
  confirmLabel: string
  runningLabel: string
  run: () => Promise<unknown>
  onDone: () => Promise<void>
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  // Close on a click outside or Escape, unless the action is running.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!running && !boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !running) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, running])

  const confirm = async (): Promise<void> => {
    if (running) return
    setRunning(true)
    setError(null)
    try {
      await run()
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setRunning(false)
    }
    // Re-read either way: the branch may have been pushed even if a later step failed.
    await onDone()
  }

  return (
    <div ref={boxRef} className="relative">
      <Button variant="outline" size="sm" onClick={() => setOpen((v) => !v)}>
        {icon} {label}
      </Button>
      {open && (
        <div className="absolute top-full right-0 z-20 mt-2 flex w-96 flex-col gap-3 rounded-xl border bg-popover p-4 text-sm shadow-lg">
          <div>
            <p className="font-medium">{title}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
          </div>
          {details && (
            <div className="flex flex-col gap-1 text-xs text-muted-foreground">{details}</div>
          )}
          {warnings && warnings.length > 0 && (
            <ul className="flex flex-col gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={running}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button size="sm" disabled={running} onClick={() => void confirm()}>
              {running ? <Loader2 className="animate-spin" /> : icon}
              {running ? runningLabel : confirmLabel}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** A link to the session's pull request, for the popovers' details. */
export function PullRequestLink({ url }: { url: string }): React.JSX.Element {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-1 text-foreground underline-offset-2 hover:underline"
    >
      {url.replace(/^https:\/\//, '')}
    </a>
  )
}
