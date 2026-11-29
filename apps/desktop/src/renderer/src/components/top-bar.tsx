import { FolderGit2, Settings as SettingsIcon, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type Section = 'sessions' | 'repos'

const SECTIONS: { id: Section; label: string; icon: typeof Workflow }[] = [
  { id: 'sessions', label: 'Sessions', icon: Workflow },
  { id: 'repos', label: 'Repos', icon: FolderGit2 }
]

interface TopBarProps {
  section: Section
  onSectionChange: (section: Section) => void
  workspacePath: string
  onOpenSettings: () => void
}

/** App-wide navigation: the work folder's name, the sections, and Settings. */
export function TopBar({
  section,
  onSectionChange,
  workspacePath,
  onOpenSettings
}: TopBarProps): React.JSX.Element {
  const folderName = workspacePath.split(/[\\/]/).filter(Boolean).pop() ?? workspacePath

  return (
    <header className="flex h-12 shrink-0 items-center gap-4 border-b px-4">
      <p className="max-w-48 truncate text-sm font-semibold" title={workspacePath}>
        {folderName}
      </p>

      <nav aria-label="Sections" className="flex items-center gap-1">
        {SECTIONS.map(({ id, label, icon: Icon }) => {
          const active = id === section
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSectionChange(id)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                active
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
            >
              <Icon className="size-4" />
              {label}
            </button>
          )
        })}
      </nav>

      <Button variant="ghost" size="sm" className="ml-auto" onClick={onOpenSettings}>
        <SettingsIcon /> Settings
      </Button>
    </header>
  )
}
