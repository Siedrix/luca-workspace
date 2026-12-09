import { useState } from 'react'
import { Sparkles, Telescope } from 'lucide-react'
import { Composer } from '@/components/sessions/composer'
import { SessionBuild } from '@/components/sessions/session-build'
import { SessionChat } from '@/components/sessions/session-chat'
import { SessionSidebar } from '@/components/sessions/session-sidebar'
import { sendToPlanner } from '@/hooks/use-session-chat'
import { useSessions } from '@/hooks/use-sessions'
import { ipcErrorMessage } from '@/lib/errors'
import { fileName } from '@/lib/file-drop'
import { sessionKind, type Session, type SessionKind } from '../../../shared/types'

/** Turns the first message into a short session title. */
function titleFrom(text: string): string {
  const line = text.split('\n')[0].trim()
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line
}

/** The last opened session, per kind and work folder, so coming back to the tab reopens it. */
const selectedKey = (kind: SessionKind, workspacePath: string): string =>
  `sessions.selected:${kind}:${workspacePath}`

/** Before research existed, the coding selection was stored without a kind. */
const legacySelectedKey = (workspacePath: string): string => `sessions.selected:${workspacePath}`

function storedSelection(kind: SessionKind, workspacePath: string): string | null {
  try {
    const saved = localStorage.getItem(selectedKey(kind, workspacePath))
    if (saved !== null || kind !== 'code') return saved
    const legacy = localStorage.getItem(legacySelectedKey(workspacePath))
    if (legacy !== null) {
      localStorage.setItem(selectedKey(kind, workspacePath), legacy)
      localStorage.removeItem(legacySelectedKey(workspacePath))
    }
    return legacy
  } catch {
    return null
  }
}

/** A research report handed to a new coding session. */
export interface CodingHandoff {
  /** Prefilled in the new-session composer; the user can edit it before sending. */
  text: string
  researchId: string
}

interface SessionsProps {
  kind: SessionKind
  workspacePath: string
  /** Research only: hands a report to a new coding session. */
  onStartCoding?: (handoff: CodingHandoff) => void
  /** Coding only: a report to start a new session from. */
  handoff?: CodingHandoff | null
  onHandoffUsed?: () => void
}

/** Sessions run on the whole work folder; the main process resolves which one. */
export function Sessions({
  kind,
  workspacePath,
  onStartCoding,
  handoff,
  onHandoffUsed
}: SessionsProps): React.JSX.Element {
  const { sessions: all, loading, error, reload } = useSessions()
  const sessions = all.filter((s) => sessionKind(s) === kind)
  const persistSelection = (id: string | null): void => {
    try {
      if (id === null) localStorage.removeItem(selectedKey(kind, workspacePath))
      else localStorage.setItem(selectedKey(kind, workspacePath), id)
    } catch {
      // Remembering the session is a convenience; ignore storage failures.
    }
  }
  // A hand-off opens the new-session composer instead of the last session.
  const [selectedId, setSelectedIdState] = useState<string | null>(() => {
    if (handoff) {
      persistSelection(null)
      return null
    }
    return storedSelection(kind, workspacePath)
  })
  const setSelectedId = (id: string | null): void => {
    setSelectedIdState(id)
    persistSelection(id)
  }
  const [showArchived, setShowArchived] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const selected = sessions.find((s) => s.id === selectedId) ?? null

  const setArchived = async (session: Session, archived: boolean): Promise<void> => {
    setActionError(null)
    try {
      await window.api.setSessionArchived(session.id, archived)
      if (archived && session.id === selectedId) setSelectedId(null)
    } catch (err) {
      setActionError(ipcErrorMessage(err))
    }
    await reload()
  }

  return (
    <div className="flex min-h-0 flex-1">
      <SessionSidebar
        kind={kind}
        sessions={sessions}
        loading={loading}
        error={error ?? actionError}
        selectedId={selected?.id ?? null}
        onSelect={setSelectedId}
        showArchived={showArchived}
        onToggleArchived={() => setShowArchived((v) => !v)}
        onArchive={setArchived}
      />
      {selected && (kind === 'research' || selected.phase === 'planning') ? (
        <SessionChat
          session={selected}
          onChanged={reload}
          onStartCoding={
            kind === 'research' && onStartCoding
              ? (text) => onStartCoding({ text, researchId: selected.id })
              : undefined
          }
        />
      ) : selected ? (
        <SessionBuild session={selected} onChanged={reload} />
      ) : (
        <NewSession
          // Remount when a new hand-off arrives so the composer picks up its text.
          key={handoff?.researchId ?? 'new'}
          kind={kind}
          handoff={kind === 'code' ? (handoff ?? null) : null}
          onCreated={async (session) => {
            if (handoff) onHandoffUsed?.()
            await reload()
            setShowArchived(false)
            setSelectedId(session.id)
          }}
        />
      )}
    </div>
  )
}

function NewSession({
  kind,
  handoff,
  onCreated
}: {
  kind: SessionKind
  handoff: CodingHandoff | null
  onCreated: (session: Session) => Promise<void>
}): React.JSX.Element {
  const [error, setError] = useState<string | null>(null)
  const research = kind === 'research'

  const start = async (text: string, files: string[]): Promise<void> => {
    setError(null)
    try {
      const session = await window.api.createSession({
        title: titleFrom(text || fileName(files[0] ?? '')),
        kind,
        ...(handoff ? { researchId: handoff.researchId } : {})
      })
      // A failure to copy the files shows in the new session's chat.
      sendToPlanner(session.id, text, files).catch(() => {})
      await onCreated(session)
    } catch (err) {
      setError(ipcErrorMessage(err))
      throw err
    }
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-24">
      <div className="flex w-full max-w-2xl flex-col gap-6">
        <h1 className="flex items-center justify-center gap-3 text-4xl font-medium tracking-tight">
          {research ? (
            <Telescope className="size-8 text-sky-500" />
          ) : (
            <Sparkles className="size-8 text-amber-500" />
          )}
          {research ? 'What should we research?' : 'What should we plan?'}
        </h1>
        <Composer
          placeholder={research ? 'Ask a question to investigate…' : 'Describe a change…'}
          onSend={start}
          initialText={handoff?.text}
          autoFocus
          className="min-h-36"
        />
        {error && <p className="text-center text-sm text-destructive">{error}</p>}
      </div>
    </div>
  )
}
