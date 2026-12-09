import { useEffect, useRef, useState } from 'react'
import { ChevronRight, File, FileText, Loader2, TerminalSquare, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Markdown } from '@/components/markdown'
import { addDraftFiles } from '@/hooks/use-composer-draft'
import { useFileDrop } from '@/hooks/use-file-drop'
import {
  onPlanChanged,
  splitAttachments,
  useSessionChat,
  type ChatMessage
} from '@/hooks/use-session-chat'
import { fileName } from '@/lib/file-drop'
import { parseQuestionsReply } from '@/lib/questions'
import { cn } from '@/lib/utils'
import type { Session } from '../../../../shared/types'
import { BuildBar } from './build-bar'
import { Composer } from './composer'
import { DropOverlay } from './drop-overlay'
import { PhaseBadge } from './phase'
import { PlanPanel } from './plan-panel'
import { QuestionCard } from './question-card'

/**
 * One session's planning chat, with the plan as an artifact panel on the right (like Claude):
 * it opens by itself when the planner writes a plan, and from the plan cards in the chat.
 */
export function SessionChat({
  session,
  onChanged
}: {
  session: Session
  /** Re-reads sessions, e.g. after building started. */
  onChanged: () => Promise<void>
}): React.JSX.Element {
  const { messages, running, activity, error, send, stop } = useSessionChat(session.id)
  const endRef = useRef<HTMLDivElement>(null)
  const readOnly = session.phase !== 'planning' || Boolean(session.archivedAt)
  const [panel, setPanel] = useState<{ sessionId: string; path: string } | null>(null)
  const panelPath = panel?.sessionId === session.id ? panel.path : null
  // Files dropped anywhere under the header (messages, composer, plan) attach to this session's draft.
  const draftKey = `session:${session.id}`
  const { dragging, handlers } = useFileDrop((paths) => addDraftFiles(draftKey, paths), !readOnly)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, running, activity, session.id])

  // Show the plan as soon as the planner writes it.
  useEffect(
    () =>
      onPlanChanged((sessionId, path) => {
        if (sessionId === session.id) setPanel({ sessionId, path })
      }),
    [session.id]
  )

  // Questions take answers only until the user replies after them.
  const lastUserIndex = messages.findLastIndex((m) => m.role === 'user')

  const buildBar =
    session.planPath && !readOnly ? (
      <BuildBar session={session} plannerRunning={running} onStarted={onChanged} />
    ) : null

  const togglePanel = (path: string): void =>
    setPanel(panelPath === path ? null : { sessionId: session.id, path })

  // The header spans the whole width; the chat and the right column sit under it.
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-6">
        <h1 className="min-w-0 truncate text-sm font-medium">{session.title}</h1>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {session.planPath && (
            <Button
              variant={panelPath === session.planPath ? 'secondary' : 'outline'}
              size="sm"
              title={session.planPath}
              onClick={() => togglePanel(session.planPath!)}
            >
              <FileText /> Plan
            </Button>
          )}
          <PhaseBadge phase={session.phase} />
        </div>
      </header>

      <div {...handlers} className="relative flex min-h-0 flex-1">
        {dragging && <DropOverlay />}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 py-8">
              {messages.length === 0 && !running && (
                <p className="text-center text-sm text-muted-foreground">
                  Describe what you want to plan. The plan is written to docs/plans.
                </p>
              )}
              {messages.map((m, i) => (
                <Message
                  key={m.id}
                  message={m}
                  activePath={panelPath}
                  onOpenArtifact={togglePanel}
                  canAnswer={i > lastUserIndex && !readOnly && !running}
                  onAnswer={send}
                />
              ))}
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

          <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 pb-6">
            <Composer
              key={session.id}
              draftKey={draftKey}
              placeholder={readOnly ? 'This session is no longer planning.' : 'Reply…'}
              onSend={send}
              disabled={readOnly}
              busy={running}
              onStop={stop}
              autoFocus
              dropZone={false}
            />
          </div>
        </div>

        {/* Right of the chat: the build card tops its own column, or the plan panel while open. */}
        {panelPath ? (
          <PlanPanel
            sessionId={session.id}
            path={panelPath}
            onClose={() => setPanel(null)}
            top={buildBar}
          />
        ) : (
          buildBar && (
            <aside className="w-72 shrink-0 overflow-y-auto border-l p-4">{buildBar}</aside>
          )
        )}
      </div>
    </div>
  )
}

function Message({
  message: m,
  activePath,
  onOpenArtifact,
  canAnswer,
  onAnswer
}: {
  message: ChatMessage
  activePath: string | null
  onOpenArtifact: (path: string) => void
  /** This reply's questions can still be answered. */
  canAnswer: boolean
  onAnswer: (text: string) => Promise<void>
}): React.JSX.Element {
  switch (m.role) {
    case 'user': {
      const { text, files } = splitAttachments(m.text)
      return (
        <div className="ml-auto flex max-w-[80%] flex-col items-end gap-1.5">
          {files.length > 0 && (
            <ul className="flex flex-wrap justify-end gap-1.5">
              {files.map((path) => (
                <li
                  key={path}
                  title={path}
                  className="flex h-7 max-w-56 items-center gap-1.5 rounded-md border bg-card px-2 text-xs"
                >
                  <File className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate">{fileName(path)}</span>
                </li>
              ))}
            </ul>
          )}
          {text && (
            <div className="rounded-2xl bg-muted px-4 py-2.5 text-sm whitespace-pre-wrap">
              {text}
            </div>
          )}
        </div>
      )
    }
    case 'command':
      return (
        <div className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 font-mono text-xs">
          <TerminalSquare className="mt-px size-3.5 shrink-0 text-muted-foreground" />
          <code className="min-w-0 break-all whitespace-pre-wrap">{m.text}</code>
        </div>
      )
    case 'note':
      return <p className="text-center text-xs text-muted-foreground">{m.text}</p>
    case 'artifact':
      return (
        <button
          type="button"
          onClick={() => onOpenArtifact(m.text)}
          className={cn(
            'group flex w-full max-w-md items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/60',
            activePath === m.text && 'border-ring/60'
          )}
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
            <FileText className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">
              {m.text.split(/[\\/]/).pop()}
            </span>
            <span className="block text-xs text-muted-foreground">
              {m.label === 'updated' ? 'Plan updated' : 'Plan written'} · Click to open
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </button>
      )
    default: {
      const reply = parseQuestionsReply(m.text)
      if (!reply) return <Markdown>{m.text}</Markdown>
      return (
        <div className="flex flex-col gap-3">
          {reply.before && <Markdown>{reply.before}</Markdown>}
          <QuestionCard questions={reply.questions} active={canAnswer} onSubmit={onAnswer} />
          {reply.after && <Markdown>{reply.after}</Markdown>}
        </div>
      )
    }
  }
}
