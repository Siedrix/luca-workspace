import { useEffect, useRef, useState } from 'react'
import { FileText, Loader2, TerminalSquare, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSessionChat } from '@/hooks/use-session-chat'
import { ipcErrorMessage } from '@/lib/errors'
import type { Session } from '../../../../shared/types'
import { Composer } from './composer'
import { PhaseBadge } from './phase'

/** One session's planning chat: header, messages, and the composer pinned to the bottom. */
export function SessionChat({ session }: { session: Session }): React.JSX.Element {
  const { messages, running, activity, error, send, stop } = useSessionChat(session.id)
  const endRef = useRef<HTMLDivElement>(null)
  const readOnly = session.phase !== 'planning' || Boolean(session.archivedAt)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, running, activity, session.id])

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-6">
        <h1 className="min-w-0 truncate text-sm font-medium">{session.title}</h1>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {session.planPath && <PlanButton session={session} />}
          <PhaseBadge phase={session.phase} />
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-8">
          {messages.length === 0 && !running && (
            <p className="text-center text-sm text-muted-foreground">
              Describe what you want to plan. The plan is written to docs/plans.
            </p>
          )}
          {messages.map((m) =>
            m.role === 'user' ? (
              <div
                key={m.id}
                className="ml-auto max-w-[80%] rounded-2xl bg-muted px-4 py-2.5 text-sm whitespace-pre-wrap"
              >
                {m.text}
              </div>
            ) : m.role === 'command' ? (
              <div
                key={m.id}
                className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 font-mono text-xs"
              >
                <TerminalSquare className="mt-px size-3.5 shrink-0 text-muted-foreground" />
                <code className="min-w-0 break-all whitespace-pre-wrap">{m.text}</code>
              </div>
            ) : m.role === 'note' ? (
              <p key={m.id} className="text-center text-xs text-muted-foreground">
                {m.text}
              </p>
            ) : (
              <div key={m.id} className="text-sm leading-relaxed whitespace-pre-wrap">
                {m.text}
              </div>
            )
          )}
          {running && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
              <span className="truncate">{activity ?? 'Thinking…'}</span>
            </div>
          )}
          {error && !running && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
              <p className="min-w-0 break-words">{error}</p>
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl px-6 pb-6">
        <Composer
          key={session.id}
          placeholder={readOnly ? 'This session is no longer planning.' : 'Reply…'}
          onSend={send}
          disabled={readOnly}
          busy={running}
          onStop={stop}
          autoFocus
        />
      </div>
    </div>
  )
}

/** The plan the planner wrote, opened in the default Markdown app. */
function PlanButton({ session }: { session: Session }): React.JSX.Element {
  const [error, setError] = useState<string | null>(null)
  const name = session.planPath?.split(/[\\/]/).pop()
  return (
    <Button
      variant="outline"
      size="sm"
      title={error ?? session.planPath ?? undefined}
      onClick={() => {
        setError(null)
        window.api.openPlan(session.id).catch((err) => setError(ipcErrorMessage(err)))
      }}
      className={error ? 'border-destructive/60' : undefined}
    >
      <FileText /> {name}
    </Button>
  )
}
