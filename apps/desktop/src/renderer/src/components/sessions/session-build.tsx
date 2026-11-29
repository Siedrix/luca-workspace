import { useState } from 'react'
import { FileText, GitBranch } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Session } from '../../../../shared/types'
import { BuilderTerminal } from './builder-terminal'
import { MoveToBranch } from './move-to-branch'
import { PhaseBadge } from './phase'
import { PlanPanel } from './plan-panel'
import { PushToQa } from './push-to-qa'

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
  const [showPlan, setShowPlan] = useState(true)
  const active = !session.archivedAt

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
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {session.phase === 'building' && active && (
            <MoveToBranch session={session} onMoved={onChanged} />
          )}
          {session.phase === 'moved' && active && (
            <PushToQa session={session} onPushed={onChanged} />
          )}
          {session.planPath && (
            <Button
              variant={showPlan ? 'secondary' : 'outline'}
              size="sm"
              title={session.planPath}
              onClick={() => setShowPlan((v) => !v)}
            >
              <FileText /> Plan
            </Button>
          )}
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
        {showPlan && session.planPath && (
          <PlanPanel
            sessionId={session.id}
            path={session.planPath}
            onClose={() => setShowPlan(false)}
          />
        )}
      </div>
    </div>
  )
}
