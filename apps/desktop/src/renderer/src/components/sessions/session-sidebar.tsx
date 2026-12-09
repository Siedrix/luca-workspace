import { Archive, ArchiveRestore, GitMerge, Loader2, Plus } from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { sessionKind, type Session, type SessionKind } from '../../../../shared/types'
import { PhaseDot, ResearchDot } from './phase'

interface SessionSidebarProps {
  /** Only changes the empty text; `sessions` is already filtered to this kind. */
  kind: SessionKind
  sessions: Session[]
  loading: boolean
  error: string | null
  selectedId: string | null
  onSelect: (id: string | null) => void
  showArchived: boolean
  onToggleArchived: () => void
  onArchive: (session: Session, archived: boolean) => void
}

/** Claude-style left column: New session on top, then the sessions, newest first. */
export function SessionSidebar({
  kind,
  sessions,
  loading,
  error,
  selectedId,
  onSelect,
  showArchived,
  onToggleArchived,
  onArchive
}: SessionSidebarProps): React.JSX.Element {
  const archivedCount = sessions.filter((s) => s.archivedAt).length
  const visible = sessions.filter((s) => Boolean(s.archivedAt) === showArchived)

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground">
      <div className="p-2">
        <button
          type="button"
          onClick={() => onSelect(null)}
          className={cn(
            'flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
            selectedId === null ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent/60'
          )}
        >
          <Plus className="size-4" /> New session
        </button>
      </div>

      <p className="px-5 pt-3 pb-1 text-xs font-medium text-muted-foreground">
        {showArchived ? 'Archived' : 'Recents'}
      </p>

      <ScrollArea className="min-h-0 flex-1">
        <div className="px-2 pb-2">
          {loading ? (
            <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading…
            </div>
          ) : error ? (
            <p className="px-3 py-2 text-sm text-destructive">{error}</p>
          ) : visible.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              {showArchived
                ? 'No archived sessions.'
                : kind === 'research'
                  ? 'No research yet.'
                  : 'No sessions yet.'}
            </p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {visible.map((session) => (
                <SidebarItem
                  key={session.id}
                  session={session}
                  selected={session.id === selectedId}
                  onSelect={() => onSelect(session.id)}
                  onArchive={() => onArchive(session, !session.archivedAt)}
                />
              ))}
            </ul>
          )}
        </div>
      </ScrollArea>

      {(archivedCount > 0 || showArchived) && (
        <div className="border-t p-2">
          <button
            type="button"
            onClick={onToggleArchived}
            className="flex h-8 w-full items-center gap-2 rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-foreground"
          >
            <Archive className="size-4" />
            {showArchived ? 'Back to recents' : `Archived (${archivedCount})`}
          </button>
        </div>
      )}
    </aside>
  )
}

function SidebarItem({
  session,
  selected,
  onSelect,
  onArchive
}: {
  session: Session
  selected: boolean
  onSelect: () => void
  onArchive: () => void
}): React.JSX.Element {
  const isArchived = Boolean(session.archivedAt)
  return (
    <li
      className={cn(
        'group flex items-center rounded-lg transition-colors',
        selected ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent/60'
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? 'page' : undefined}
        className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-3 text-left outline-none"
      >
        {sessionKind(session) === 'research' ? (
          <ResearchDot hasDocs={(session.docPaths?.length ?? 0) > 0} />
        ) : session.mergedAt ? (
          <span title="Merged" aria-label="Merged" className="flex shrink-0">
            <GitMerge className="size-3.5 text-violet-500" />
          </span>
        ) : (
          <PhaseDot phase={session.phase} />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{session.title}</span>
          <span className="block truncate text-xs text-muted-foreground" title={session.createdAt}>
            {relativeTime(session.createdAt)}
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={onArchive}
        aria-label={isArchived ? 'Restore session' : 'Archive session'}
        title={isArchived ? 'Restore' : 'Archive'}
        className="mr-1 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
      >
        {isArchived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
      </button>
    </li>
  )
}
