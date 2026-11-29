import { GitPullRequest } from 'lucide-react'
import { BranchAction, PullRequestLink } from './branch-action'
import type { Session } from '../../../../shared/types'

/** Header button for a moved session: pushes its branch and opens its pull request into main. */
export function OpenPr({
  session,
  warnings,
  onChanged
}: {
  session: Session
  warnings: string[]
  onChanged: () => Promise<void>
}): React.JSX.Element {
  return (
    <BranchAction
      icon={<GitPullRequest />}
      label={session.prUrl ? 'Pull request' : 'Open PR'}
      title="Pull request into main"
      description={
        <>
          Pushes <code className="font-mono">{session.branch}</code> and opens its pull request into
          main, or finds the one already open. Only committed work goes; your checkout isn&apos;t
          switched.
        </>
      }
      details={session.prUrl && <PullRequestLink url={session.prUrl} />}
      confirmLabel={session.prUrl ? 'Push branch' : 'Open PR'}
      warnings={warnings}
      runningLabel="Pushing…"
      run={() => window.api.openPullRequest(session.id)}
      onDone={onChanged}
    />
  )
}
