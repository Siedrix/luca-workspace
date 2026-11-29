import { FlaskConical, Rocket } from 'lucide-react'
import { relativeTime } from '@/lib/time'
import { BranchAction } from './branch-action'
import type { EnvBranch, Session } from '../../../../shared/types'

const ENVS: Record<EnvBranch, { label: string; icon: React.ReactNode }> = {
  dev: { label: 'dev', icon: <FlaskConical /> },
  qa: { label: 'QA', icon: <Rocket /> }
}

/**
 * Header button for a moved session: pushes its branch, merges it into `env` (`dev` or `qa`)
 * and pushes that, which deploys the environment. It doesn't open a PR; that's Open PR.
 */
export function PushToEnv({
  env,
  session,
  warnings,
  onChanged
}: {
  env: EnvBranch
  session: Session
  warnings: string[]
  onChanged: () => Promise<void>
}): React.JSX.Element {
  const { label, icon } = ENVS[env]
  const pushedAt = env === 'qa' ? session.qaPushedAt : session.devPushedAt
  const commit = env === 'qa' ? session.qaCommit : session.devCommit
  const branch = <code className="font-mono">{env}</code>

  return (
    <BranchAction
      icon={icon}
      label={`Push to ${label}`}
      title={`Push to the ${label} environment`}
      description={
        <>
          Pushes <code className="font-mono">{session.branch}</code>, merges it into {branch} and
          pushes {branch}, which deploys {label}. Only committed work goes; your checkout isn&apos;t
          switched.
        </>
      }
      details={
        (pushedAt || !session.prUrl) && (
          <>
            {pushedAt && (
              <span>
                Last pushed to {label} {relativeTime(pushedAt)}
                {commit && (
                  <>
                    {' '}
                    at <code className="font-mono">{commit.slice(0, 7)}</code>
                  </>
                )}
              </span>
            )}
            {!session.prUrl && (
              <span>
                No pull request into main yet: the weekly {branch} reset drops branches without one.
              </span>
            )}
          </>
        )
      }
      confirmLabel={pushedAt ? 'Push again' : `Push to ${label}`}
      warnings={warnings}
      runningLabel="Pushing…"
      run={() => window.api.pushToEnv(session.id, env)}
      onDone={onChanged}
    />
  )
}
