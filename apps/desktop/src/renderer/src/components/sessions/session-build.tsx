import { useEffect, useRef, useState } from 'react'
import {
  ExternalLink,
  FileInput,
  FileText,
  GitBranch,
  GitCommit,
  GitMerge,
  GitPullRequest,
  Loader2,
  Paperclip,
  TriangleAlert,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useBranchStatus } from '@/hooks/use-branch-status'
import { useFileDrop } from '@/hooks/use-file-drop'
import { ipcErrorMessage } from '@/lib/errors'
import { changesSummary } from '@/lib/changes'
import { cn } from '@/lib/utils'
import { repoHasEnvs, type Session } from '../../../../shared/types'
import { BranchGate } from './branch-gate'
import { BuilderTerminal, type BuilderTerminalControl } from './builder-terminal'
import { ChangesPanel } from './changes-panel'
import { MoveToBranch } from './move-to-branch'
import { MergedBadge, PhaseBadge } from './phase'
import { OpenPr } from './open-pr'
import { PlanPanel } from './plan-panel'
import { PushToEnv } from './push-to-env'
import { SessionMenu } from './session-menu'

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
  onChanged,
  onArchive
}: {
  session: Session
  /** Re-reads sessions, e.g. after a move. */
  onChanged: () => Promise<void>
  /** Archives or restores this session. */
  onArchive: (archived: boolean) => Promise<void> | void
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

  // Files dropped anywhere under the header, or picked with the paperclip, go to the terminal.
  const terminal = useRef<BuilderTerminalControl>(null)
  const [terminalRunning, setTerminalRunning] = useState(false)
  const canAttach = active && terminalRunning
  const [attachError, setAttachError] = useState<string | null>(null)
  const attach = async (paths: string[]): Promise<void> => {
    setAttachError(null)
    try {
      await terminal.current?.insertPaths(paths)
    } catch (err) {
      setAttachError(ipcErrorMessage(err))
    }
  }
  // Once moved, Claude Code runs in the repo checkout, so only while that is on this branch.
  const offBranch = session.phase === 'moved' && status !== null && !status.checkedOut
  // Nothing starts before the first status read; if that read fails, openBuilder still checks.
  const waiting = session.phase === 'moved' && status === null && !branch.error

  // The branch changed under the builder (the poll noticed): stop it, since unmounting the
  // terminal only detaches the view. Once per off-branch spell.
  const stoppedOffBranch = useRef<string | null>(null)
  useEffect(() => {
    if (!offBranch) {
      stoppedOffBranch.current = null
      return
    }
    if (terminalRunning && stoppedOffBranch.current !== session.id) {
      stoppedOffBranch.current = session.id
      void window.api.stopBuilder(session.id).catch(() => undefined)
    }
  }, [offBranch, terminalRunning, session.id])

  const { dragging, handlers } = useFileDrop((paths) => void attach(paths), canAttach)
  const pick = async (): Promise<void> => attach(await window.api.pickAttachments())

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-6">
        <Button
          variant="ghost"
          size="icon-sm"
          className="-ml-2 shrink-0"
          disabled={!canAttach}
          onClick={() => void pick()}
          aria-label="Attach files"
          title={
            canAttach
              ? 'Attach files: types their paths into Claude Code'
              : 'Claude Code is not running'
          }
        >
          <Paperclip />
        </Button>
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
            title={
              session.mergedAt
                ? `Merged into main ${new Date(session.mergedAt).toLocaleString()}. Open the pull request on GitHub: ${session.prUrl}`
                : `Open the pull request on GitHub: ${session.prUrl}`
            }
            className={cn(
              'flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors hover:bg-muted',
              session.mergedAt
                ? 'border-violet-500/40 text-violet-500 hover:text-violet-500'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {session.mergedAt ? (
              <GitMerge className="size-3.5" />
            ) : (
              <GitPullRequest className="size-3.5" />
            )}
            {prLabel(session.prUrl)}
            {session.mergedAt && <span>· Merged</span>}
            <ExternalLink className="size-3" />
          </a>
        )}
        {/* Merged without a known PR link: the badge alone. */}
        {session.mergedAt && !session.prUrl && <MergedBadge mergedAt={session.mergedAt} />}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {session.phase === 'building' && active && (
            <MoveToBranch session={session} onMoved={afterAction} />
          )}
          {/* Once merged there is nothing left to open or push. */}
          {session.phase === 'moved' && active && !session.mergedAt && (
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
          <SessionMenu session={session} onArchive={(archived) => void onArchive(archived)} />
        </div>
      </header>

      {attachError && (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-2 border-b bg-destructive/10 px-6 py-2 text-sm"
        >
          <TriangleAlert className="size-4 shrink-0 text-destructive" />
          <p className="min-w-0 flex-1 truncate">{attachError}</p>
          <button
            type="button"
            onClick={() => setAttachError(null)}
            aria-label="Dismiss"
            className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      <div {...handlers} className="relative flex min-h-0 flex-1">
        {dragging && (
          <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center gap-2 rounded-lg border-2 border-dashed border-ring/60 bg-background/70 text-sm font-medium text-muted-foreground backdrop-blur-[1px]">
            <FileInput className="size-4" /> Drop to insert the file paths into Claude Code
          </div>
        )}
        {!active ? (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
            This session is archived.
          </div>
        ) : waiting ? (
          <div className="flex min-w-0 flex-1 items-center justify-center gap-2 bg-[#0a0a0a] text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking branch…
          </div>
        ) : offBranch && status ? (
          <BranchGate session={session} status={status} onDone={() => branch.refresh()} />
        ) : (
          // A new key after a move (or a checkout back onto the branch) restarts the terminal in
          // the repo, resuming the conversation.
          <BuilderTerminal
            key={`${session.id}:${session.phase}:${session.phase === 'moved' && status?.checkedOut}`}
            sessionId={session.id}
            control={terminal}
            onRunningChange={setTerminalRunning}
          />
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
