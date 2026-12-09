import { FolderGit2, GitBranch, Loader2 } from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import type { GitRepo } from '../../../shared/types'

interface RepoListProps {
  repos: GitRepo[]
  loading?: boolean
  error?: string | null
  className?: string
}

/** The git repos at the top level of the work folder. */
export function RepoList({ repos, loading, error, className }: RepoListProps): React.JSX.Element {
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Scanning folder…
      </div>
    )
  }

  if (error) {
    return <p className="py-8 text-center text-sm text-destructive">{error}</p>
  }

  return (
    <div className={cn('flex min-h-0 flex-col gap-3', className)}>
      {repos.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          No git repositories found at the top level of this folder.
        </p>
      ) : (
        <ScrollArea className="min-h-0 flex-1 rounded-lg border">
          <ul className="divide-y">
            {repos.map((repo) => (
              <li key={repo.path} className="flex items-center gap-3 px-4 py-3">
                <FolderGit2 className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="truncate text-sm font-medium">{repo.name}</p>
                    {repo.branch && (
                      <span
                        className="flex min-w-0 items-center gap-1 font-mono text-xs text-muted-foreground"
                        title={repo.branch}
                      >
                        <GitBranch className="size-3 shrink-0" />
                        <span className="truncate">{repo.branch}</span>
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{repo.path}</p>
                </div>
              </li>
            ))}
          </ul>
        </ScrollArea>
      )}
    </div>
  )
}

