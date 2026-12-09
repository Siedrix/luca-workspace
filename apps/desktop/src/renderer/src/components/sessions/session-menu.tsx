import { Archive, ArchiveRestore, MoreHorizontal } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { Button } from '@/components/ui/button'
import type { Session } from '../../../../shared/types'

const itemClass =
  'flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground'

/** The `⋯` menu at the right of a session's header. */
export function SessionMenu({
  session,
  onArchive
}: {
  session: Session
  onArchive: (archived: boolean) => void
}): React.JSX.Element {
  const archived = Boolean(session.archivedAt)
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Session actions" title="More">
          <MoreHorizontal />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-48 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {/* More session actions (rename, delete, copy path…) go here as more items. */}
          <DropdownMenu.Item className={itemClass} onSelect={() => onArchive(!archived)}>
            {archived ? (
              <>
                <ArchiveRestore /> Restore
              </>
            ) : (
              <>
                <Archive /> Archive
              </>
            )}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
