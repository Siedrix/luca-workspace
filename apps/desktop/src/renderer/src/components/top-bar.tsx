import { Fragment } from 'react'
import {
  FolderGit2,
  LayoutList,
  NotebookText,
  Settings as SettingsIcon,
  Telescope,
  Users,
  Workflow
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { dragRegion, noDragRegion, trafficLightGutter } from '@/lib/window-chrome'

/** `sessions` is the Coding section; the id is kept so saved selections still work. */
export type Section = 'research' | 'sessions' | 'repos' | 'docs' | 'linear' | 'team'

/** Sections in groups; a divider separates each group from the next. */
const SECTION_GROUPS: { id: Section; label: string; icon: typeof Workflow }[][] = [
  [{ id: 'team', label: 'Team', icon: Users }],
  [
    { id: 'research', label: 'Research', icon: Telescope },
    { id: 'sessions', label: 'Coding', icon: Workflow },
    { id: 'repos', label: 'Repos', icon: FolderGit2 }
  ],
  [
    { id: 'docs', label: 'Docs', icon: NotebookText },
    { id: 'linear', label: 'Linear', icon: LayoutList }
  ]
]

interface TopBarProps {
  section: Section
  onSectionChange: (section: Section) => void
  workspacePath: string
  onOpenSettings: () => void
  /** Sessions needing a look, per section; shown as a small count on its tab. */
  counts?: Partial<Record<Section, number>>
}

/** App-wide navigation: the work folder's name, the sections, and Settings. */
export function TopBar({
  section,
  onSectionChange,
  workspacePath,
  onOpenSettings,
  counts = {}
}: TopBarProps): React.JSX.Element {
  const folderName = workspacePath.split(/[\\/]/).filter(Boolean).pop() ?? workspacePath

  return (
    <header
      className={cn(
        'flex h-12 shrink-0 items-center gap-4 border-b pr-4 select-none',
        trafficLightGutter('pl-4'),
        dragRegion
      )}
    >
      <p className="max-w-48 truncate text-sm font-semibold" title={workspacePath}>
        {folderName}
      </p>

      <nav aria-label="Sections" className={cn('flex items-center gap-1', noDragRegion)}>
        {SECTION_GROUPS.map((group, i) => (
          <Fragment key={group[0].id}>
            {i > 0 && <span aria-hidden className="mx-1 h-5 w-px bg-border" />}
            {group.map(({ id, label, icon: Icon }) => {
              const active = id === section
              const count = counts[id] ?? 0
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
                  {count > 0 && (
                    <span
                      className="flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] leading-none font-semibold text-black tabular-nums"
                      aria-label={`${count} need${count === 1 ? 's' : ''} a look`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              )
            })}
          </Fragment>
        ))}
      </nav>

      <Button
        variant="ghost"
        size="sm"
        className={cn('ml-auto', noDragRegion)}
        onClick={onOpenSettings}
      >
        <SettingsIcon /> Settings
      </Button>
    </header>
  )
}
