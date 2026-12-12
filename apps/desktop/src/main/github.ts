import { execFile } from 'child_process'
import { readdir } from 'fs/promises'
import { join } from 'path'
import { promisify } from 'util'
import { pathEnv } from './planner'
import { currentBranch } from './workspace'
import type { GitHubUser, GitRepo, RemoteRepo, TeamMergedPr } from '../shared/types'

const run = promisify(execFile)

/** The GitHub org whose repos the work folder holds. */
const GITHUB_ORG = 'luca-edu'
/** A clone of a big repo can take a while; everything else should be quick. */
const CLONE_TIMEOUT_MS = 10 * 60_000

/**
 * Runs the GitHub CLI in `cwd` and returns its trimmed stdout. A trailing `{ timeout }` overrides
 * the 60 s default for that call.
 */
export async function gh(
  cwd: string,
  ...args: Array<string | { timeout: number }>
): Promise<string> {
  const last = args[args.length - 1]
  const timeout = typeof last === 'object' ? last.timeout : 60_000
  const argv = args.filter((a): a is string => typeof a === 'string')
  try {
    const { stdout } = await run('gh', argv, {
      cwd,
      timeout,
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, PATH: pathEnv() }
    })
    return stdout.trim()
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error('The GitHub CLI (gh) is not installed. Install it and run `gh auth login`.', {
        cause: err
      })
    }
    const stderr = (err as { stderr?: string }).stderr?.trim()
    throw new Error(stderr?.split('\n').pop() || (err as Error).message, { cause: err })
  }
}

/** The last list from GitHub, so a clone can check its name without running `gh` again. */
let lastList: RemoteRepo[] | null = null
/** Repos being cloned right now, so a second click can't clone the same one twice. */
const cloning = new Set<string>()

/** The org's non-archived, non-empty repos, sorted by name. */
export async function listOrgRepos(): Promise<RemoteRepo[]> {
  const out = await gh(
    process.cwd(),
    'repo',
    'list',
    GITHUB_ORG,
    '--no-archived',
    '--limit',
    '500',
    '--json',
    'name,description,isEmpty,isPrivate,url'
  )
  const raw = JSON.parse(out || '[]') as Array<RemoteRepo & { isEmpty: boolean }>
  lastList = raw
    .filter((r) => !r.isEmpty)
    .map(({ name, description, isPrivate, url }) => ({
      name,
      description: description || null,
      isPrivate,
      url
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  return lastList
}

/** Lowercased names of every top-level folder in `root`, git or not. */
async function folderNames(root: string): Promise<Set<string>> {
  const entries = await readdir(root, { withFileTypes: true })
  return new Set(entries.filter((e) => e.isDirectory()).map((e) => e.name.toLowerCase()))
}

/** Org repos with no folder of the same name (case-insensitive) in `root`. */
export async function missingOrgRepos(root: string): Promise<RemoteRepo[]> {
  const [repos, folders] = await Promise.all([listOrgRepos(), folderNames(root)])
  return repos.filter((r) => !folders.has(r.name.toLowerCase()))
}

/** Clones one org repo into `root/<name>`. Only names GitHub listed are accepted. */
export async function cloneOrgRepo(root: string, name: string): Promise<GitRepo> {
  const list = lastList ?? (await listOrgRepos())
  const repo = list.find((r) => r.name === name)
  if (!repo) throw new Error(`${name} is not a ${GITHUB_ORG} repo.`)
  if (cloning.has(repo.name)) throw new Error(`${repo.name} is already being cloned.`)

  cloning.add(repo.name)
  try {
    if ((await folderNames(root)).has(repo.name.toLowerCase())) {
      throw new Error(`A folder called ${repo.name} already exists in the work folder.`)
    }
    await gh(root, 'repo', 'clone', `${GITHUB_ORG}/${repo.name}`, repo.name, {
      timeout: CLONE_TIMEOUT_MS
    })
    const path = join(root, repo.name)
    return { name: repo.name, path, branch: await currentBranch(path) }
  } finally {
    cloning.delete(repo.name)
  }
}

/** GitHub search returns at most this many results. */
const SEARCH_MAX = 1000

/** The org's members, cached for the session; they change rarely. */
let lastMembers: GitHubUser[] | null = null

/** Members of the org, sorted by login. Rejects with a clear message when the token can't see them. */
export async function listOrgMembers(): Promise<GitHubUser[]> {
  if (lastMembers) return lastMembers
  let out: string
  try {
    // --paginate prints one JSON array per page; --jq flattens them to one object per line.
    out = await gh(
      process.cwd(),
      'api',
      `orgs/${GITHUB_ORG}/members`,
      '--paginate',
      '--jq',
      '.[] | {login, avatar_url}'
    )
  } catch (err) {
    throw new Error(
      `Couldn't list the ${GITHUB_ORG} members on GitHub (${(err as Error).message}). Type a login instead.`,
      { cause: err }
    )
  }
  const members = out
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { login: string; avatar_url: string | null })
    .map((m) => ({ login: m.login, name: null, avatarUrl: m.avatar_url || null }))
    .sort((a, b) => a.login.localeCompare(b.login, undefined, { sensitivity: 'base' }))
  lastMembers = members
  return members
}

/** GitHub logins: letters, digits and single hyphens, up to 39 characters. */
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/

export function isGitHubLogin(login: unknown): login is string {
  return typeof login === 'string' && LOGIN.test(login)
}

/** Looks up one user by login, for a login typed by hand. */
export async function getGitHubUser(login: unknown): Promise<GitHubUser> {
  const trimmed = typeof login === 'string' ? login.trim().replace(/^@/, '') : ''
  if (!isGitHubLogin(trimmed)) throw new Error('That is not a valid GitHub login.')
  let out: string
  try {
    out = await gh(process.cwd(), 'api', `users/${trimmed}`)
  } catch (err) {
    throw new Error(`GitHub has no user called ${trimmed}.`, { cause: err })
  }
  const user = JSON.parse(out) as { login: string; name: string | null; avatar_url: string | null }
  return { login: user.login, name: user.name || null, avatarUrl: user.avatar_url || null }
}

/**
 * PRs by `login` merged into `main` since `since` (YYYY-MM-DD), newest first, counting only org
 * repos named in `repos` (lowercased): the repos cloned in the work folder, which are the ones
 * that matter. PRs in org repos with no local folder are left out.
 * This counts PRs merged into `main` only: direct pushes to `main` aren't counted.
 */
export async function listMergedToMain(
  login: string,
  since: string,
  repos: ReadonlySet<string>
): Promise<TeamMergedPr[]> {
  if (!isGitHubLogin(login)) throw new Error('That is not a valid GitHub login.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Error('Bad date.')
  const search = (...filters: string[]): Promise<string> =>
    gh(
      process.cwd(),
      'search',
      'prs',
      '--owner',
      GITHUB_ORG,
      ...filters,
      '--merged',
      '--base',
      'main',
      '--merged-at',
      `>=${since}`,
      '--json',
      'number,title,url,repository,closedAt,author'
    )
  let out: string
  try {
    out = await search('--author', login, '--limit', '200')
  } catch (err) {
    // GitHub search refuses `author:` for some accounts it hides from search ("The listed users
    // cannot be searched…"), even though their PRs still show up in other searches. Fall back to
    // every PR merged into main across the org and keep this user's.
    if (!/cannot be searched/i.test((err as Error).message)) throw err
    out = await search('--limit', String(SEARCH_MAX))
    const all = JSON.parse(out || '[]') as Array<{ author?: { login?: string } }>
    if (all.length >= SEARCH_MAX) {
      throw new Error(
        `GitHub won't search by @${login}, and the org has too many merged PRs to look through.`,
        { cause: err }
      )
    }
    const wanted = login.toLowerCase()
    out = JSON.stringify(all.filter((pr) => pr.author?.login?.toLowerCase() === wanted))
  }
  const raw = JSON.parse(out || '[]') as Array<{
    number: number
    title: string
    url: string
    repository: { nameWithOwner?: string; name?: string }
    closedAt: string
  }>
  return (
    raw
      .filter((pr) => {
        const name = pr.repository.name ?? pr.repository.nameWithOwner?.split('/').pop() ?? ''
        return repos.has(name.toLowerCase())
      })
      // Search results have no mergedAt; for a merged PR, closedAt is when it was merged.
      .map((pr) => ({
        number: pr.number,
        title: pr.title,
        url: pr.url,
        repository: pr.repository.nameWithOwner ?? `${GITHUB_ORG}/${pr.repository.name ?? ''}`,
        mergedAt: pr.closedAt
      }))
      .sort((a, b) => b.mergedAt.localeCompare(a.mergedAt))
  )
}
