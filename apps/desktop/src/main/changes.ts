import { git, isSessionFolder, latestMain } from './build'
import { getSession } from './sessions'
import { scanWorkspace } from './workspace'
import type { BranchCommit, BranchStatus, ChangedFile } from '../shared/types'

const MAX_COMMITS = 200
/** Field and record separators for `git log`, so subjects can hold anything. */
const FS = '\x1f'
const RS = '\x1e'

async function hasRef(repo: string, ref: string): Promise<boolean> {
  return git(repo, 'rev-parse', '--verify', '--quiet', ref)
    .then(() => true)
    .catch(() => false)
}

async function count(repo: string, range: string): Promise<number> {
  return Number(await git(repo, 'rev-list', '--count', range).catch(() => '0')) || 0
}

/**
 * `git status --porcelain=v2 -z`. v2 because `git()` trims its output, which would eat the
 * leading space of a v1 ` M` line. Codes come back in v1 form (` M`, `??`) for display.
 */
function parseStatus(out: string): ChangedFile[] {
  const files: ChangedFile[] = []
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]
    const kind = entry[0]
    if (kind === '?') files.push({ code: '??', path: entry.slice(2) })
    else if (kind === '1' || kind === '2' || kind === 'u') {
      const fields = entry.split(' ')
      // Fields before the path: 1 → 8, 2 → 9 (plus the score), u → 10.
      const skip = kind === '1' ? 8 : kind === '2' ? 9 : 10
      const code = fields[1].replace(/\./g, ' ')
      files.push({ code: kind === 'u' ? 'UU' : code, path: fields.slice(skip).join(' ') })
      if (kind === '2') i++ // the rename's old path is the next entry
    }
  }
  return files
}

/**
 * What a session branch holds: its commits since main, which of them origin has, and the
 * uncommitted files where it is checked out. Lets someone see nothing is left behind before
 * opening a PR or pushing to QA.
 */
export async function branchStatus(
  root: string,
  sessionId: string,
  fetch = false
): Promise<BranchStatus> {
  const session = await getSession(root, sessionId)
  if (!session) throw new Error('Session not found.')
  const repo = (await scanWorkspace(root)).repos.find((r) => r.name === session.repo)
  if (!repo) throw new Error(`${String(session.repo)} is not a repo in the work folder.`)
  const branch = session.branch
  const local = `refs/heads/${branch}`
  const remote = `refs/remotes/origin/${branch}`

  const hasOrigin = (await git(repo.path, 'remote')).split('\n').includes('origin')
  if (fetch && hasOrigin) {
    // Only the branch itself; it may not exist on origin yet.
    await git(repo.path, 'fetch', 'origin', `+${local}:${remote}`).catch(() => undefined)
  }
  const base = await latestMain(repo.path, fetch).catch(() => null)
  const head = (await hasRef(repo.path, local)) ? await git(repo.path, 'rev-parse', local) : null
  const onOrigin = hasOrigin && (await hasRef(repo.path, remote))

  let commits: BranchCommit[] = []
  if (head) {
    const pushed = new Set(
      onOrigin
        ? (
            await git(
              repo.path,
              'rev-list',
              remote,
              ...(base ? [`^${base}`] : []),
              `--max-count=${MAX_COMMITS * 2}`
            )
          )
            .split('\n')
            .filter(Boolean)
        : []
    )
    const log = await git(
      repo.path,
      'log',
      `--max-count=${MAX_COMMITS}`,
      `--format=%H${FS}%s${FS}%an${FS}%aI${RS}`,
      local,
      ...(base ? [`^${base}`] : [])
    )
    commits = log
      .split(RS)
      .map((r) => r.trim())
      .filter(Boolean)
      .map((record) => {
        const [sha, subject, author, date] = record.split(FS)
        return { sha, subject, author, date, pushed: pushed.has(sha) }
      })
  }
  const ahead = head
    ? onOrigin
      ? await count(repo.path, `${remote}..${local}`)
      : commits.length
    : 0
  const behind = head && onOrigin ? await count(repo.path, `${local}..${remote}`) : 0

  // Building: files live in the session worktree. Moved: in the repo checkout, if it's on the branch.
  let cwd: string | null = null
  let checkoutBranch: string | null = null
  if (session.phase === 'building' && isSessionFolder(session.worktree)) {
    cwd = session.worktree
  } else if (session.phase === 'moved') {
    const current = await git(repo.path, 'branch', '--show-current').catch(() => '')
    if (current === branch) cwd = repo.path
    checkoutBranch = current || null
  }
  const files = cwd
    ? parseStatus(await git(cwd, 'status', '--porcelain=v2', '-z', '--untracked-files=all'))
    : []

  return {
    branch,
    base,
    checkedOut: Boolean(cwd),
    checkoutBranch,
    cwd,
    onOrigin,
    ahead,
    behind,
    commits,
    files,
    head
  }
}
