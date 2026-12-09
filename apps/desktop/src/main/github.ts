import { execFile } from 'child_process'
import { readdir } from 'fs/promises'
import { join } from 'path'
import { promisify } from 'util'
import { pathEnv } from './planner'
import { currentBranch } from './workspace'
import type { GitRepo, RemoteRepo } from '../shared/types'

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
