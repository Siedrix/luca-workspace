import { useEffect, useRef } from 'react'
import { GitBranch, Info } from 'lucide-react'
import { useSessionChat } from '@/hooks/use-session-chat'
import type { Session } from '../../../../shared/types'
import { Composer } from './composer'
import { PhaseBadge } from './phase'

/** One session's planning chat: header, messages, and the composer pinned to the bottom. */
export function SessionChat({ session }: { session: Session }): React.JSX.Element {
  const { messages, send } = useSessionChat(session.id)
  const endRef = useRef<HTMLDivElement>(null)
  const readOnly = session.phase !== 'planning' || Boolean(session.archivedAt)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, session.id])

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-6">
        <h1 className="min-w-0 truncate text-sm font-medium">{session.title}</h1>
        <span className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
          {session.repo}
          <span aria-hidden>·</span>
          <GitBranch className="size-3" />
          <span className="font-mono">{session.branch}</span>
        </span>
        <div className="ml-auto">
          <PhaseBadge phase={session.phase} />
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-8">
          {messages.length === 0 && (
            <p className="text-center text-sm text-muted-foreground">
              Describe what you want to change in {session.repo}.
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
            ) : (
              <div key={m.id} className="text-sm leading-relaxed whitespace-pre-wrap">
                {m.text}
              </div>
            )
          )}
          {messages.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              The planner isn&apos;t connected yet, so messages are saved but get no reply.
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
          autoFocus
        />
      </div>
    </div>
  )
}
