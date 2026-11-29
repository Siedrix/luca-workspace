import { useState } from 'react'
import { ChevronDown, FolderGit2, Sparkles } from 'lucide-react'
import { Composer } from '@/components/sessions/composer'
import { SessionChat } from '@/components/sessions/session-chat'
import { SessionSidebar } from '@/components/sessions/session-sidebar'
import { appendChat } from '@/hooks/use-session-chat'
import { useSessions } from '@/hooks/use-sessions'
import { useWorkspaceScan } from '@/hooks/use-workspace-scan'
import { ipcErrorMessage } from '@/lib/errors'
import type { GitRepo, Session } from '../../../shared/types'

interface SessionsProps {
  workspacePath: string
}

/** Turns the first message into a short session title. */
function titleFrom(text: string): string {
  const line = text.split('\n')[0].trim()
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line
}

export function Sessions({ workspacePath }: SessionsProps): React.JSX.Element {
  const { sessions, loading, error, reload } = useSessions()
  const [selectedId, setSelectedId] = useState<string | null>(null)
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
        sessions={sessions}
        loading={loading}
        error={error ?? actionError}
        selectedId={selected?.id ?? null}
        onSelect={setSelectedId}
        showArchived={showArchived}
        onToggleArchived={() => setShowArchived((v) => !v)}
        onArchive={setArchived}
      />
      {selected ? (
        <SessionChat session={selected} />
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
  const { repos, loading } = useWorkspaceScan(workspacePath)
  const [repoPath, setRepoPath] = useState('')
  const [error, setError] = useState<string | null>(null)
  const selected = repos.some((r) => r.path === repoPath) ? repoPath : (repos[0]?.path ?? '')
  const noRepos = !loading && repos.length === 0

  const start = async (text: string): Promise<void> => {
    setError(null)
    try {
      const session = await window.api.createSession({ repoPath: selected, title: titleFrom(text) })
      appendChat(session.id, { role: 'user', text })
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
          <Sparkles className="size-8 text-amber-500" />
          What should we plan?
        </h1>
        <Composer
          placeholder={
            noRepos ? 'Add a git repository to the work folder first.' : 'Describe a change…'
          }
          onSend={start}
          disabled={!selected}
          autoFocus
          className="min-h-36"
          footer={
            <RepoPicker repos={repos} loading={loading} value={selected} onChange={setRepoPath} />
          }
        />
        {error && <p className="text-center text-sm text-destructive">{error}</p>}
        <p className="text-center text-xs text-muted-foreground">
          Each session plans in its own chat, then builds on its own branch.
        </p>
      </div>
    </div>
  )
}

function RepoPicker({
  repos,
  loading,
  value,
  onChange
}: {
  repos: GitRepo[]
  loading: boolean
  value: string
  onChange: (path: string) => void
}): React.JSX.Element {
  const name = repos.find((r) => r.path === value)?.name
  return (
    <label className="relative flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-within:ring-3 focus-within:ring-ring/50">
      <FolderGit2 className="size-4 shrink-0" />
      <span className="truncate">{loading ? 'Loading repos…' : (name ?? 'No repositories')}</span>
      <ChevronDown className="size-3.5 shrink-0" />
      {/* The native select sits invisibly on top, so it keeps keyboard and OS menu behavior. */}
      <select
        aria-label="Repository"
        className="absolute inset-0 cursor-pointer opacity-0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={loading || repos.length === 0}
      >
        {repos.map((repo) => (
          <option key={repo.path} value={repo.path}>
            {repo.name}
          </option>
        ))}
      </select>
    </label>
  )
}
