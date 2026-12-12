import { spawn } from 'child_process'
import { tmpdir } from 'os'
import { git } from './build'
import { findClaude, pathEnv, readPlan } from './planner'
import { getSession } from './sessions'
import { scanWorkspace } from './workspace'

/** How much of the plan Haiku reads: the heading and goal are at the top. */
const PLAN_CHARS = 4000
const TIMEOUT_MS = 30_000
const BRANCH = /^(feat|fix|chore|refactor|docs)\/[a-z0-9]+(?:-[a-z0-9]+)*$/

const SYSTEM_PROMPT = [
  'You name git branches for a piece of work described by a session title and its plan.',
  'Reply with only the branch name, as <prefix>/<slug>.',
  'prefix: feat for new behaviour or improvements, fix for a bug fix, refactor for restructuring without behaviour change, chore for tooling or dependencies, docs for documentation only.',
  'slug: 2 to 5 lowercase words joined by hyphens, under 40 characters, naming what changes (e.g. builder-branch-gate). No ticket numbers, dates or filler words.',
  'Ignore example branch names that appear inside the plan. No quotes, punctuation or explanation.'
].join('\n')

/** Names already suggested, so reopening the Move to branch box doesn't ask again. */
const cache = new Map<string, string>()

/** Runs Claude Code headless on Haiku with no tools, and returns its reply. */
async function askHaiku(prompt: string): Promise<string> {
  const child = spawn(
    await findClaude(),
    [
      '-p',
      '--model',
      'haiku',
      '--tools',
      '',
      '--no-session-persistence',
      '--strict-mcp-config',
      '--setting-sources',
      '',
      '--system-prompt',
      SYSTEM_PROMPT
    ],
    // Outside the work folder, so no project settings or CLAUDE.md are read.
    { cwd: tmpdir(), env: { ...process.env, PATH: pathEnv() }, stdio: ['pipe', 'pipe', 'pipe'] }
  )
  return new Promise((resolve, reject) => {
    let out = ''
    let err = ''
    const timer = setTimeout(() => child.kill('SIGTERM'), TIMEOUT_MS)
    child.stdout.on('data', (d: Buffer) => (out += d.toString()))
    child.stderr.on('data', (d: Buffer) => (err += d.toString()))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve(out)
      else reject(new Error(err.trim() || `claude exited with code ${code}`))
    })
    // On stdin, so plan text starting with "-" can't be read as a flag.
    child.stdin.end(prompt)
  })
}

/**
 * A branch name for moving a building session, chosen by Haiku from the title and plan, e.g.
 * `feat/builder-branch-gate`. A name the repo already has gets a `-2`, `-3`… suffix. Null when
 * Haiku can't be reached or replies with something that isn't a branch name; the renderer then
 * keeps its own suggestion.
 */
export async function suggestBranchName(root: string, sessionId: string): Promise<string | null> {
  const cached = cache.get(sessionId)
  if (cached) return cached
  const session = await getSession(root, sessionId)
  if (!session) throw new Error('Session not found.')
  const plan = session.planPath ? await readPlan(root, session.planPath) : null
  const prompt = [
    `Session title: ${session.title}`,
    session.planPath ? `Plan file: ${session.planPath}` : '',
    plan ? `Plan (start):\n${plan.content.slice(0, PLAN_CHARS)}` : ''
  ]
    .filter(Boolean)
    .join('\n\n')

  let reply: string
  try {
    reply = await askHaiku(prompt)
  } catch {
    return null
  }
  const name = reply
    .trim()
    .split('\n')[0]
    .replace(/^[`'"]+|[`'".]+$/g, '')
    .trim()
  if (!BRANCH.test(name) || name.length > 60) return null

  // The move refuses a name the repo already has, so suggest a free one.
  const repo = (await scanWorkspace(root)).repos.find((r) => r.name === session.repo)
  let free = name
  if (repo) {
    const taken = (branch: string): Promise<boolean> =>
      git(repo.path, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)
        .then(() => true)
        .catch(() => false)
    for (let n = 2; (await taken(free)) && n < 20; n++) free = `${name}-${n}`
  }
  cache.set(sessionId, free)
  return free
}
