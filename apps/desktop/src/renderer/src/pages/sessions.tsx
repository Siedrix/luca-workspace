import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Composer } from '@/components/sessions/composer'
import { DropOverlay } from '@/components/sessions/drop-overlay'
import { SessionBuild } from '@/components/sessions/session-build'
import { SessionChat } from '@/components/sessions/session-chat'
import { SessionSidebar } from '@/components/sessions/session-sidebar'
import { useAttention } from '@/hooks/use-attention'
import { addDraftFiles, clearDraft } from '@/hooks/use-composer-draft'
import { useFileDrop } from '@/hooks/use-file-drop'
import { sendToPlanner } from '@/hooks/use-session-chat'
import { useSessions } from '@/hooks/use-sessions'
import { ipcErrorMessage } from '@/lib/errors'
import { fileName } from '@/lib/file-drop'
import type { Session } from '../../../shared/types'

/** Turns the first message into a short session title. */
function titleFrom(text: string): string {
  const line = text.split('\n')[0].trim()
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line
}

/** The last opened session, per work folder, so coming back to the tab reopens it. */
const selectedKey = (workspacePath: string): string => `sessions.selected:${workspacePath}`

function storedSelection(workspacePath: string): string | null {
  try {
    return localStorage.getItem(selectedKey(workspacePath))
  } catch {
    return null
  }
}

interface SessionsProps {
  workspacePath: string
  /** Open this session, e.g. from a clicked notification. The nonce makes a repeat open count. */
  focusSessionId?: { id: string; nonce: number } | null
}

/** Sessions run on the whole work folder; the main process resolves which one. */
export function Sessions({ workspacePath, focusSessionId }: SessionsProps): React.JSX.Element {
  const { sessions, loading, error, reload } = useSessions()
  const attention = useAttention()
  const [selectedId, setSelectedIdState] = useState<string | null>(() =>
    storedSelection(workspacePath)
  )
  const setSelectedId = (id: string | null): void => {
    setSelectedIdState(id)
    try {
      if (id === null) localStorage.removeItem(selectedKey(workspacePath))
      else localStorage.setItem(selectedKey(workspacePath), id)
    } catch {
      // Remembering the session is a convenience; ignore storage failures.
    }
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
    if (!selectedId) return
    try {
      localStorage.setItem(selectedKey(workspacePath), selectedId)
    } catch {
      // Remembering the session is a convenience; ignore storage failures.
    }
  }, [selectedId, workspacePath])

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
    } catch (err) {
      setActionError(ipcErrorMessage(err))
    }
    await reload()
  }

  return (
    <div className="flex min-h-0 flex-1">
      <SessionSidebar
        sessions={sessions}
        loading={loading}
        error={error ?? actionError}
        selectedId={selected?.id ?? null}
        attention={attention}
        onSelect={setSelectedId}
        showArchived={showArchived}
        onToggleArchived={() => setShowArchived((v) => !v)}
        onArchive={setArchived}
      />
      {selected?.phase === 'planning' ? (
        <SessionChat session={selected} onChanged={reload} />
      ) : selected ? (
        <SessionBuild session={selected} onChanged={reload} />
      ) : (
        <NewSession
          workspacePath={workspacePath}
          onCreated={async (session) => {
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
  workspacePath,
  onCreated
}: {
  workspacePath: string
  onCreated: (session: Session) => Promise<void>
}): React.JSX.Element {
  const draftKey = `new:${workspacePath}`
  const [error, setError] = useState<string | null>(null)
  // Files dropped anywhere on the page attach to the start box.
  const { dragging, handlers } = useFileDrop((paths) => addDraftFiles(draftKey, paths))

  const start = async (text: string, files: string[]): Promise<void> => {
    setError(null)
    try {
      const session = await window.api.createSession({
        title: titleFrom(text || fileName(files[0] ?? ''))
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
          <Sparkles className="size-8 text-amber-500" />
          What should we plan?
        </h1>
        <Composer
          draftKey={draftKey}
          placeholder="Describe a change…"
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
