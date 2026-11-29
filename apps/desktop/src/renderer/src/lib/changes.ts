import type { BranchStatus } from '../../../shared/types'

/** A one-line summary of what would be left behind, or that everything is on origin. */
export function changesSummary(status: BranchStatus | null): {
  ok: boolean
  lines: string[]
} {
  if (!status) return { ok: true, lines: [] }
  const lines: string[] = []
  if (status.files.length) {
    lines.push(
      `${status.files.length} uncommitted file${status.files.length === 1 ? '' : 's'} won't be included until committed.`
    )
  }
  if (!status.onOrigin && status.commits.length) {
    lines.push(
      `The branch isn't on origin yet; ${status.commits.length} commit${status.commits.length === 1 ? '' : 's'} will be pushed.`
    )
  } else if (status.ahead) {
    lines.push(`${status.ahead} commit${status.ahead === 1 ? '' : 's'} not pushed yet.`)
  }
  if (status.behind) {
    lines.push(
      `origin has ${status.behind} commit${status.behind === 1 ? '' : 's'} this branch doesn't. Pull first.`
    )
  }
  return { ok: lines.length === 0, lines }
}
