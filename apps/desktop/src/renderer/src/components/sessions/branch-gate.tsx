import { useState } from 'react'
import { GitBranchPlus, Loader2, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ipcErrorMessage } from '@/lib/errors'
import type { BranchStatus, Session } from '../../../../shared/types'

/**
 * Stands in for the builder terminal of a moved session whose repo checkout is on another branch.
 * Claude Code runs in that checkout, so it starts only once the checkout is back on the session
 * branch; Move to branch does that checkout.
 */
export function BranchGate({
  session,
  status,
  onDone
}: {
  session: Session
  status: BranchStatus
  /** Re-reads the branch status, after the move worked or not. */
  onDone: () => Promise<void> | void
}): React.JSX.Element {
  const [moving, setMoving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const move = async (): Promise<void> => {
    if (moving) return
    setMoving(true)
    setError(null)
    try {
      await window.api.checkoutSessionBranch(session.id)
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setMoving(false)
    }
    await onDone()
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center bg-[#0a0a0a] p-6">
      <div className="flex max-w-md flex-col gap-3 text-sm text-muted-foreground">
        <p>
          Claude Code runs in your{' '}
          <span className="font-medium text-foreground">{session.repo}</span> checkout, which is on{' '}
          <code className="font-mono text-foreground">
            {status.checkoutBranch ?? 'a detached HEAD'}
          </code>
          .
        </p>
        <p>
          This session&apos;s branch is{' '}
          <code className="font-mono text-foreground">{session.branch}</code>.
        </p>
        <p>A repo has one checkout, so only one moved session can run at a time.</p>
        <div>
          <Button size="sm" disabled={moving} onClick={() => void move()}>
            {moving ? <Loader2 className="animate-spin" /> : <GitBranchPlus />}
            {moving ? 'Moving…' : 'Move to branch'}
          </Button>
        </div>
        {error && (
          <p role="alert" className="flex items-start gap-2 text-foreground">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
