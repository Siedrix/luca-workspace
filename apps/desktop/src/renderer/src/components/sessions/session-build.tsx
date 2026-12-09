import { useState } from 'react'
import { ExternalLink, FileText, GitBranch, GitCommit, GitPullRequest } from 'lucide-react'
import { useBranchStatus } from '@/hooks/use-branch-status'
import { changesSummary } from '@/lib/changes'
import { cn } from '@/lib/utils'
import { repoHasEnvs, type Session } from '../../../../shared/types'
import { BuilderTerminal } from './builder-terminal'
import { ChangesPanel } from './changes-panel'
import { MoveToBranch } from './move-to-branch'
import { PhaseBadge } from './phase'
import { OpenPr } from './open-pr'
import { PlanPanel } from './plan-panel'
import { PushToEnv } from './push-to-env'

/** `PR #123` from a GitHub pull request URL, or just `PR`. */
function prLabel(url: string): string {
  const number = url.match(/\/pull\/(\d+)/)?.[1]
  return number ? `PR #${number}` : 'PR'
}

/**
 * A session past planning: the builder terminal with the plan beside it. There is no chat here,
 * so nothing can keep editing a plan that is being built. While building, Claude Code runs in
 * the session worktree; once moved to a branch, it resumes in the repo checkout.
 */
export function SessionBuild({
  session,
  onChanged
}: {
  session: Session
  /** Re-reads sessions, e.g. after a move. */
  onChanged: () => Promise<void>
}): React.JSX.Element {
  const [panel, setPanel] = useState<'plan' | 'changes' | null>(session.planPath ? 'plan' : null)
  const active = !session.archivedAt
  const branch = useBranchStatus(session.id, session.phase)
  const { status } = branch
  const warnings = changesSummary(status).lines
  // Uncommitted files plus commits origin doesn't have yet.
  const pending = status
    ? status.files.length + (status.onOrigin ? status.ahead : status.commits.length)
    : 0
  const afterAction = async (): Promise<void> => {
    await Promise.all([onChanged(), branch.refresh()])
  }
  const toggle = (next: 'plan' | 'changes'): void => setPanel((p) => (p === next ? null : next))

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-6">
        <h1 className="min-w-0 truncate text-sm font-medium">{session.title}</h1>
        {session.repo && (
          <span
            className="flex min-w-0 shrink items-center gap-1.5 truncate font-mono text-xs text-muted-foreground"
            title={session.worktree ?? undefined}
          >
            <GitBranch className="size-3.5 shrink-0" />
            {session.repo} · {session.branch}
          </span>
        )}
        {session.prUrl && (
          <a
            href={session.prUrl}
            target="_blank"
            rel="noreferrer"
            title={`Open the pull request on GitHub: ${session.prUrl}`}
            className="flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <GitPullRequest className="size-3.5" />
            {prLabel(session.prUrl)}
            <ExternalLink className="size-3" />
          </a>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {session.phase === 'building' && active && (
            <MoveToBranch session={session} onMoved={afterAction} />
          )}
          {session.phase === 'moved' && active && (
            <>
              <OpenPr session={session} warnings={warnings} onChanged={afterAction} />
              {repoHasEnvs(session.repo) && (
                <>
                  <PushToEnv
                    env="dev"
                    session={session}
                    warnings={warnings}
                    onChanged={afterAction}
                  />
                  <PushToEnv
                    env="qa"
                    session={session}
                    warnings={warnings}
                    onChanged={afterAction}
                  />
                </>
              )}
            </>
          )}
          {/* One switch for the side panel: the plan or the branch's changes. */}
          <div className="flex items-center rounded-md border p-0.5">
            {session.planPath && (
              <button
                type="button"
                title={session.planPath}
                aria-pressed={panel === 'plan'}
                onClick={() => toggle('plan')}
                className={cn(
                  'flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors [&_svg]:size-3.5',
                  panel === 'plan'
                    ? 'bg-secondary text-secondary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <FileText /> Plan
              </button>
            )}
            <button
              type="button"
              title={warnings.join('\n') || 'Commits and uncommitted files'}
              aria-pressed={panel === 'changes'}
              onClick={() => toggle('changes')}
              className={cn(
                'flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors [&_svg]:size-3.5',
                panel === 'changes'
                  ? 'bg-secondary text-secondary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <GitCommit /> Changes
              {pending > 0 && (
                <span className="rounded-full bg-amber-500/20 px-1.5 text-[10px] leading-4 text-amber-500">
                  {pending}
                </span>
              )}
            </button>
          </div>
          <PhaseBadge phase={session.phase} />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {active ? (
          // A new key after the move restarts the terminal in the repo, resuming the conversation.
          <BuilderTerminal key={`${session.id}:${session.phase}`} sessionId={session.id} />
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
            This session is archived.
          </div>
        )}
        {panel === 'plan' && session.planPath && (
          <PlanPanel
            sessionId={session.id}
            path={session.planPath}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === 'changes' && (
          <ChangesPanel
            status={status}
            error={branch.error}
            refreshing={branch.refreshing}
            onRefresh={() => void branch.refresh(true)}
            onClose={() => setPanel(null)}
          />
        )}
      </div>
    </div>
  )
}
