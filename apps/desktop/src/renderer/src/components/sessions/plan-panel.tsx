import { useState } from 'react'
import { ExternalLink, FileText, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Markdown } from '@/components/markdown'
import { usePlan } from '@/hooks/use-plan'
import { ipcErrorMessage } from '@/lib/errors'
import { headingOf } from '@/lib/plan'

/**
 * Claude-style artifact panel beside the chat: the plan rendered as Markdown, kept up to date
 * while the planner edits it.
 */
export function PlanPanel({
  sessionId,
  path,
  onClose,
  top
}: {
  sessionId: string
  path: string
  onClose: () => void
  /** Pinned at the top of the column, above the plan, e.g. the build card. */
  top?: React.ReactNode
}): React.JSX.Element {
  const { plan, loading } = usePlan(sessionId, path)
  const [error, setError] = useState<string | null>(null)
  const fileName = path.split(/[\\/]/).pop()
  const title = (plan && headingOf(plan.content)) ?? fileName

  return (
    <aside className="flex w-[46%] min-w-80 shrink-0 flex-col border-l bg-card">
      {top && <div className="shrink-0 border-b p-4">{top}</div>}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <FileText className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{title}</p>
          <p className="truncate font-mono text-[11px] text-muted-foreground">{path}</p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          title={error ?? 'Open in your Markdown app'}
          aria-label="Open in your Markdown app"
          onClick={() => {
            setError(null)
            window.api.openPlan(sessionId, path).catch((err) => setError(ipcErrorMessage(err)))
          }}
        >
          <ExternalLink />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close plan" onClick={onClose}>
          <X />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading plan…
          </div>
        ) : plan ? (
          <Markdown>{plan.content}</Markdown>
        ) : (
          <p className="text-sm text-muted-foreground">This plan can&apos;t be read right now.</p>
        )}
      </div>
    </aside>
  )
}
