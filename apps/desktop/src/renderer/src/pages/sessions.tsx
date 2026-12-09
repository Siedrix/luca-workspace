import { useEffect, useState } from 'react'
import { Sparkles, Telescope } from 'lucide-react'
import { Composer } from '@/components/sessions/composer'
import { DropOverlay } from '@/components/sessions/drop-overlay'
import { SessionBuild } from '@/components/sessions/session-build'
import { SessionChat } from '@/components/sessions/session-chat'
import { SessionSidebar } from '@/components/sessions/session-sidebar'
import { useAttention } from '@/hooks/use-attention'
import { addDraftFiles, clearDraft, setDraftText } from '@/hooks/use-composer-draft'
import { useFileDrop } from '@/hooks/use-file-drop'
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

/**
 * The start box's draft. Coding keeps the key it had before research existed, so saved drafts
 * survive.
 */
const newDraftKey = (kind: SessionKind, workspacePath: string): string =>
  kind === 'code' ? `new:${workspacePath}` : `new:${kind}:${workspacePath}`

/**
 * A research report handed to a new coding session. Its text is already in the coding start box's
 * draft, where the user can edit it before sending.
 */
export interface CodingHandoff {
  researchId: string
}

interface SessionsProps {
  kind: SessionKind
  workspacePath: string
  /** Open this session, e.g. from a clicked notification. The nonce makes a repeat open count. */
  focusSessionId?: { id: string; nonce: number } | null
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
  focusSessionId,
  onStartCoding,
  handoff,
  onHandoffUsed
}: SessionsProps): React.JSX.Element {
  const { sessions: all, loading, error, reload } = useSessions()
  const sessions = all.filter((s) => sessionKind(s) === kind)
  const attention = useAttention()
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

  // Open the session a notification pointed at. Archived sessions are never flagged, so the
  // recents list is the one to show. Done while rendering, as React suggests for state that
  // follows a prop.
  const [focusedNonce, setFocusedNonce] = useState<number | null>(null)
  if (focusSessionId && focusSessionId.nonce !== focusedNonce) {
    setFocusedNonce(focusSessionId.nonce)
    setSelectedIdState(focusSessionId.id)
    setShowArchived(false)
  }
  // The page remembers the open session; a notification's pick counts too.
  useEffect(() => {
    if (selectedId) persistSelection(selectedId)
    // persistSelection only depends on kind and workspacePath.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, kind, workspacePath])

  // Tell the main process which session is on screen, so it isn't flagged while the user is
  // looking at it. Leaving the page (another section, Settings) means none is.
  useEffect(() => {
    window.api.setViewing(selectedId)
  }, [selectedId])
  useEffect(() => () => window.api.setViewing(null), [])

  // Background checks for PRs merged on GitHub: every moved session once on open, then the one
  // being opened. Failures are ignored; the main process throttles repeats.
  useEffect(() => {
    window.api
      .checkMerged()
      .then((merged) => (merged.length > 0 ? reload() : undefined))
      .catch(() => {})
  }, [reload])
  useEffect(() => {
    if (!selectedId) return
    window.api
      .checkMerged(selectedId)
      .then((merged) => (merged.length > 0 ? reload() : undefined))
      .catch(() => {})
  }, [selectedId, reload])

  const setArchived = async (session: Session, archived: boolean): Promise<void> => {
    setActionError(null)
    try {
      await window.api.setSessionArchived(session.id, archived)
      if (archived) clearDraft(`session:${session.id}`)
      if (archived && session.id === selectedId) setSelectedId(null)
      // Restoring the open session (from its header menu) shows it in Recents, still selected.
      if (!archived && session.id === selectedId) setShowArchived(false)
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
        attention={attention}
        onSelect={setSelectedId}
        showArchived={showArchived}
        onShowArchived={setShowArchived}
        onArchive={setArchived}
      />
      {selected && (kind === 'research' || selected.phase === 'planning') ? (
        <SessionChat
          session={selected}
          onChanged={reload}
          onArchive={(archived) => setArchived(selected, archived)}
          onStartCoding={
            kind === 'research' && onStartCoding
              ? (text) => {
                  setDraftText(newDraftKey('code', workspacePath), text)
                  onStartCoding({ researchId: selected.id })
                }
              : undefined
          }
        />
      ) : selected ? (
        <SessionBuild
          session={selected}
          onChanged={reload}
          onArchive={(archived) => setArchived(selected, archived)}
        />
      ) : (
        <NewSession
          kind={kind}
          workspacePath={workspacePath}
          researchId={kind === 'code' ? (handoff?.researchId ?? null) : null}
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
  workspacePath,
  researchId,
  onCreated
}: {
  kind: SessionKind
  workspacePath: string
  /** The research session a hand-off came from, passed on to `createSession`. */
  researchId: string | null
  onCreated: (session: Session) => Promise<void>
}): React.JSX.Element {
  const draftKey = newDraftKey(kind, workspacePath)
  const [error, setError] = useState<string | null>(null)
  const research = kind === 'research'
  // Files dropped anywhere on the page attach to the start box.
  const { dragging, handlers } = useFileDrop((paths) => addDraftFiles(draftKey, paths))

  const start = async (text: string, files: string[]): Promise<void> => {
    setError(null)
    try {
      const session = await window.api.createSession({
        title: titleFrom(text || fileName(files[0] ?? '')),
        kind,
        ...(researchId ? { researchId } : {})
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
    <div
      {...handlers}
      className="relative flex min-w-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-24"
    >
      {dragging && <DropOverlay />}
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
          draftKey={draftKey}
          placeholder={research ? 'Ask a question to investigate…' : 'Describe a change…'}
          onSend={start}
          autoFocus
          dropZone={false}
          className="min-h-36"
        />
        {error && <p className="text-center text-sm text-destructive">{error}</p>}
      </div>
    </div>
  )
}
