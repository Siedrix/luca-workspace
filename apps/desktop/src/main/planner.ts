import { spawn, type ChildProcess } from 'child_process'
import { constants } from 'fs'
import { access, mkdir, readFile } from 'fs/promises'
import { homedir } from 'os'
import { isAbsolute, join, relative, resolve, sep } from 'path'
import { BrowserWindow } from 'electron'
import { flagSession } from './attention'
import { getSession, patchSession } from './sessions'
import { hasQuestionsBlock } from '../shared/questions'
import { scanWorkspace } from './workspace'
import { sessionKind } from '../shared/types'
import type { PlannerEvent, Session } from '../shared/types'

/** Where plans live, relative to the work folder. */
export const PLANS_DIR = join('docs', 'plans')

/** Where research reports go by default, relative to the work folder. */
export const RESEARCH_DIR = join('docs', 'research')

/** Folders under docs/ that research sessions must never write to. */
const RESEARCH_FORBIDDEN = [PLANS_DIR, join('docs', 'attachments')]

/** Read-only git subcommands the planner may run. */
const GIT_READ = ['status', 'log', 'diff', 'show', 'branch', 'fetch', 'remote -v', 'ls-files']

/** Read-only gh commands, plus `gh repo clone` for pulling a repo in to research it. */
const GH_COMMANDS = [
  'gh repo clone',
  'gh repo view',
  'gh repo list',
  'gh pr view',
  'gh pr list',
  'gh pr diff',
  'gh pr checks',
  'gh issue view',
  'gh issue list',
  'gh run list',
  'gh run view',
  'gh workflow list',
  'gh workflow view',
  'gh release list',
  'gh release view',
  'gh search',
  'gh auth status'
]

/** Repo folder names that are safe to put inside a permission rule. */
const SAFE_NAME = /^[\w.-]+$/

const WRITE_TOOLS = ['Write', 'Edit', 'MultiEdit']

/**
 * What the agent may do. Claude Code runs in `dontAsk` mode, so anything not listed here is
 * denied without a prompt: it can read everything but write only inside docs/plans (coding) or
 * docs/ (research; see `disallowedTools`).
 *
 * Claude Code doesn't match a `*` in the middle of a Bash rule, so `git -C <repo> log` gets one
 * rule per repo instead of `git -C * log`.
 */
function allowedTools(repos: string[], research: boolean): string[] {
  const perRepo = repos
    .filter((name) => SAFE_NAME.test(name))
    .flatMap((name) => GIT_READ.map((cmd) => `Bash(git -C ${name} ${cmd}:*)`))
  const writable = research ? 'docs' : PLANS_DIR
  return [
    'Read',
    'Glob',
    'Grep',
    'LS',
    'WebSearch',
    'WebFetch',
    'TodoWrite',
    ...WRITE_TOOLS.map((tool) => `${tool}(${writable}/**)`),
    ...GH_COMMANDS.map((cmd) => `Bash(${cmd}:*)`),
    ...perRepo
  ]
}

/** Deny rules win over allow rules, so research can't write plans or attachments. */
function disallowedTools(): string[] {
  return RESEARCH_FORBIDDEN.flatMap((dir) => WRITE_TOOLS.map((tool) => `${tool}(${dir}/**)`))
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

/** How the agent may use Bash; shared by the planning and research prompts. */
const BASH_RULES = [
  'Use Bash as little as possible. The user reviews every command you run, so:',
  "- Use Read, Glob and Grep for anything about files: listing folders, finding files, reading code and config, and reading a repo's .git/config for its remote. Never use Bash for these.",
  '- Use Bash only for what those tools cannot do: talking to GitHub with gh, and git history.',
  '- Run one command per Bash call and wait for its result before the next. Never run Bash calls in parallel.',
  '- Each command must be ONE simple command run from the work folder: no `cd`, `&&`, `;`, pipes, loops, subshells or redirects. Anything else is denied.',
  '- Before each command, say in one short sentence why you are running it.',
  'The commands that work:',
  `- \`gh repo clone <owner>/<repo>\` to download a repository into the work folder (always clone a fresh copy to get the latest)`,
  `- read-only gh: ${GH_COMMANDS.filter((c) => c !== 'gh repo clone').join(', ')}`,
  `- read-only git in a repo folder: \`git -C <repo> ${GIT_READ.join('|')} ...\` (repos cloned during this turn work from the next message)`,
  'If a command is denied, use a simpler one or a file tool instead. Bash is not blocked as a whole.'
].join('\n')

/** How the agent asks the user questions the app shows as pickers. */
const QUESTIONS_RULES = [
  'When you need answers from the user before you can write or change the plan or report, ask them in a `questions` block instead of a numbered list. The app shows it as pickers and sends the answers back as the next message. The block is a fenced code block with the language `questions` holding a JSON array, for example:',
  '```questions',
  '[{"header":"Screen","question":"Which screen gets the icon?","multiSelect":false,"options":[{"label":"Programa Luca (Recommended)","description":"views/ProgramaLuca/ProgramaLucaPage.tsx: one section per course and week"},{"label":"My Classes","description":"Also uses accordions"}]}]',
  '```',
  'Rules for the block:',
  '- 1 to 4 questions, each with 2 to 4 options. Put the option you recommend first and add " (Recommended)" to its label.',
  '- `header` is a short chip label of at most 12 characters. `label` is 1 to 5 words; put file paths and trade-offs in `description`. Markdown inline code in `description` is fine.',
  '- Set `multiSelect` to true only when several options can be picked together.',
  '- Do not add an "Other" option; the app always offers a free-text answer.',
  '- Use only one block per reply, and put it at the end. Before it, say in one or two sentences what you found; do not repeat the questions in prose.',
  '- After the block, stop and wait for the answers.'
].join('\n')

/** The planner's system prompt, built here so the renderer can't change it. */
export function plannerPrompt(root: string, session: Session): string {
  const plan = session.planPath
    ? `This session's plan is ${session.planPath}. Keep editing that file; never start another one.`
    : `When you have enough to go on, write the plan to ${PLANS_DIR}/${today()}-<short-slug>.md, starting with a "# Title" line. Write exactly one plan per session, and keep editing that same file as it changes.`
  return [
    `You are the planning step of a session in the work folder ${root}. It holds several git repositories and a docs folder.`,
    'Your job is to research and talk the change through with the user, then write a plan. Do not implement anything: a separate builder does that once planning is done.',
    plan,
    `You can read any file and search the web. You cannot write or edit anything outside ${PLANS_DIR}/; those attempts are denied.`,
    BASH_RULES,
    QUESTIONS_RULES,
    'Keep replies short. When you write or update the plan, say so and name the file.'
  ].join('\n\n')
}

/** The research agent's system prompt, built here so the renderer can't change it. */
export function researchPrompt(root: string, session: Session): string {
  const docs = session.docPaths ?? []
  const where = docs.length
    ? `This session's documents are: ${docs.join(', ')}. Keep editing them; create a new one only if the user asks.`
    : `Write the report to ${RESEARCH_DIR}/${today()}-<short-slug>.md, starting with a "# Title" line. If the user asks for a different folder, use it, as long as it is under docs/ and not ${PLANS_DIR} or docs/attachments.`
  return [
    `You are the research step of a session in the work folder ${root}. It holds several git repositories and a docs folder.`,
    'Your job is to investigate the question with the user (code in the repos, the web, GitHub) and deliver the findings as a Markdown report. Do not change code.',
    where,
    'Write one report by default and keep editing it as the research moves on. Write additional documents only when the user asks for them.',
    `You can read any file and search the web. You cannot write or edit anything outside docs/, nor inside ${PLANS_DIR}/ or docs/attachments/; those attempts are denied.`,
    BASH_RULES,
    QUESTIONS_RULES,
    'Cite sources (file paths, URLs, PR numbers) in the report. Keep replies short; when you write or update a document, say so and name the file.'
  ].join('\n\n')
}

let claudePath: Promise<string> | null = null

/** Apps opened from Finder don't get the shell's PATH, so look in the usual install places. */
export function findClaude(): Promise<string> {
  claudePath ??= (async () => {
    const candidates = [
      join(homedir(), '.local', 'bin', 'claude'),
      join(homedir(), '.claude', 'local', 'claude'),
      '/opt/homebrew/bin/claude',
      '/usr/local/bin/claude'
    ]
    for (const path of candidates) {
      try {
        await access(path, constants.X_OK)
        return path
      } catch {
        // try the next one
      }
    }
    return 'claude'
  })()
  return claudePath
}

export function pathEnv(): string {
  const extra = [join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin']
  return [process.env.PATH, ...extra].filter(Boolean).join(':')
}

const running = new Map<string, ChildProcess>()

export function runningPlanners(): string[] {
  return [...running.keys()]
}

/** Turns the user stopped, so their exit is reported as stopped rather than as an error. */
const stopped = new Set<string>()

export function stopPlanner(sessionId: string): void {
  const child = running.get(sessionId)
  if (!child) return
  stopped.add(sessionId)
  child.kill('SIGTERM')
}

export function stopAllPlanners(): void {
  for (const child of running.values()) child.kill('SIGTERM')
}

function emit(event: PlannerEvent): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('planner:event', event)
}

/** Returns `path` relative to the work folder if it is a Markdown file inside docs/plans. */
export function planPathIn(root: string, path: string): string | null {
  const plansRoot = resolve(root, PLANS_DIR) + sep
  const absolute = resolve(root, path)
  if (!absolute.startsWith(plansRoot) || !absolute.toLowerCase().endsWith('.md')) return null
  return relative(root, absolute)
}

/**
 * Returns `path` relative to the work folder if it is a Markdown file a research session may
 * write: anywhere under docs/ except docs/plans and docs/attachments.
 */
export function researchDocPathIn(root: string, path: string): string | null {
  const docsRoot = resolve(root, 'docs') + sep
  const absolute = resolve(root, path)
  if (!absolute.startsWith(docsRoot) || !absolute.toLowerCase().endsWith('.md')) return null
  if (RESEARCH_FORBIDDEN.some((dir) => absolute.startsWith(resolve(root, dir) + sep))) return null
  return relative(root, absolute)
}

/** The path checker for a session's own documents. */
export function docPathChecker(session: Session): (root: string, path: string) => string | null {
  return sessionKind(session) === 'research' ? researchDocPathIn : planPathIn
}

/** One line describing a tool call, e.g. "Reading luca-docs/README.md". */
function describeTool(root: string, name: string, input: Record<string, unknown>): string {
  const rel = (p: unknown): string =>
    typeof p === 'string' ? (isAbsolute(p) ? relative(root, p) || p : p) : ''
  switch (name) {
    case 'Read':
      return `Reading ${rel(input.file_path)}`
    case 'Write':
      return `Writing ${rel(input.file_path)}`
    case 'Edit':
    case 'MultiEdit':
      return `Editing ${rel(input.file_path)}`
    case 'Glob':
    case 'Grep':
      return `Searching for ${String(input.pattern ?? '')}`
    case 'Bash':
      return `Running ${String(input.command ?? '').split('\n')[0]}`
    case 'WebSearch':
      return `Searching the web for ${String(input.query ?? '')}`
    case 'WebFetch':
      return `Reading ${String(input.url ?? '')}`
    default:
      return `Using ${name}`
  }
}

/**
 * Reads a document that `check` accepts (by default a plan inside docs/plans). Returns null for
 * anything it rejects or that can't be read.
 */
export async function readPlan(
  root: string,
  path: string,
  check: (root: string, path: string) => string | null = planPathIn
): Promise<{ path: string; content: string } | null> {
  const doc = check(root, path)
  if (!doc) return null
  try {
    return { path: doc, content: await readFile(join(root, doc), 'utf8') }
  } catch {
    return null
  }
}

/** First "# Heading" of a plan or report, used as the session title. */
async function docTitle(root: string, docPath: string): Promise<string | null> {
  try {
    const text = await readFile(join(root, docPath), 'utf8')
    const match = text.match(/^#\s+(.+?)\s*#*\s*$/m)
    return match ? match[1].slice(0, 120) : null
  } catch {
    return null
  }
}

/**
 * Runs one planner turn with real Claude Code in the work folder. The conversation id is the
 * session id, so the first turn uses `--session-id` and later turns `--resume`. Resolves once
 * the process has started; progress and the result arrive as `planner:event`s.
 */
export async function sendPlannerMessage(
  root: string,
  sessionId: string,
  text: string
): Promise<void> {
  if (typeof sessionId !== 'string' || typeof text !== 'string' || !text.trim()) {
    throw new Error('Nothing to send.')
  }
  if (running.has(sessionId)) throw new Error('The planner is still working on the last message.')
  const session = await getSession(root, sessionId)
  if (!session) throw new Error('Session not found.')
  if (session.archivedAt) throw new Error('This session is archived.')
  if (session.phase !== 'planning') throw new Error('This session is no longer planning.')
  const research = sessionKind(session) === 'research'
  const checkPath = docPathChecker(session)

  await mkdir(join(root, research ? RESEARCH_DIR : PLANS_DIR), { recursive: true })

  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    'dontAsk',
    '--allowedTools',
    ...allowedTools(
      (await scanWorkspace(root)).repos.map((r) => r.name),
      research
    ),
    ...(research ? ['--disallowedTools', ...disallowedTools()] : []),
    '--append-system-prompt',
    research ? researchPrompt(root, session) : plannerPrompt(root, session),
    ...(session.plannerStartedAt ? ['--resume', sessionId] : ['--session-id', sessionId])
  ]

  const child = spawn(await findClaude(), args, {
    cwd: root,
    env: { ...process.env, PATH: pathEnv() },
    stdio: ['pipe', 'pipe', 'pipe']
  })
  running.set(sessionId, child)
  // The message goes in on stdin, so text starting with "-" can't be read as a flag.
  child.stdin.end(text)

  // Plan or research files this turn wrote, by tool call id, confirmed once the tool succeeds.
  const pendingWrites = new Map<string, { plan: string; tool: string }>()
  // Blocks already sent to the renderer this turn.
  const seen = new Set<string>()
  // The turn's last reply, to tell a finished turn from one waiting on answers.
  let lastText = ''
  let resultError: string | null = null
  let gotResult = false
  let stderr = ''
  let buffer = ''

  const handle = async (event: Record<string, unknown>): Promise<void> => {
    const type = event.type
    if (type === 'system' && event.subtype === 'init' && !session.plannerStartedAt) {
      session.plannerStartedAt = new Date().toISOString()
      await patchSession(root, sessionId, () => ({ plannerStartedAt: session.plannerStartedAt }))
    } else if (type === 'assistant') {
      const message = (event.message ?? {}) as { id?: string; content?: unknown[] }
      for (const block of (message.content ?? []) as Record<string, unknown>[]) {
        if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
          const text = block.text.trim()
          lastText = text
          // Stable id, so a block that arrives twice is shown once.
          const id = `${message.id ?? 'msg'}:${text}`
          if (seen.has(id)) continue
          seen.add(id)
          emit({ sessionId, kind: 'text', id, text })
        } else if (block.type === 'tool_use') {
          const id = String(block.id)
          if (seen.has(id)) continue
          seen.add(id)
          const input = (block.input ?? {}) as Record<string, unknown>
          const name = String(block.name)
          emit({ sessionId, kind: 'activity', text: describeTool(root, name, input) })
          // Every shell command stays in the chat so the user can review what ran.
          if (name === 'Bash' && typeof input.command === 'string') {
            emit({ sessionId, kind: 'command', id, text: input.command })
          }
          if (
            ['Write', 'Edit', 'MultiEdit'].includes(name) &&
            typeof input.file_path === 'string'
          ) {
            const plan = checkPath(root, input.file_path)
            if (plan) pendingWrites.set(String(block.id), { plan, tool: name })
          }
        }
      }
    } else if (type === 'user') {
      const content = (event.message as { content?: unknown })?.content
      if (Array.isArray(content)) {
        for (const block of content as Record<string, unknown>[]) {
          const write = pendingWrites.get(String(block.tool_use_id))
          if (block.type !== 'tool_result' || !write || block.is_error) continue
          let created = false
          if (research) {
            // Link every new document; the first one is the main report and names the session.
            const docs = session.docPaths ?? []
            if (!docs.includes(write.plan)) {
              created = true
              session.docPaths = [...docs, write.plan]
              const title = docs.length === 0 ? await docTitle(root, write.plan) : null
              await patchSession(root, sessionId, (current) => {
                const existing = current.docPaths ?? []
                if (existing.includes(write.plan)) return {}
                return {
                  docPaths: [...existing, write.plan],
                  ...(existing.length === 0 && title ? { title } : {})
                }
              }).catch(() => undefined)
            }
          } else if (!session.planPath) {
            // The plan checker: link the first plan this session writes, and copy its title.
            session.planPath = write.plan
            created = true
            const title = await docTitle(root, write.plan)
            await patchSession(root, sessionId, (current) =>
              current.planPath ? {} : { planPath: write.plan, ...(title ? { title } : {}) }
            ).catch(() => undefined)
          }
          emit({
            sessionId,
            kind: 'plan',
            id: String(block.tool_use_id),
            path: write.plan,
            action: created || write.tool === 'Write' ? 'wrote' : 'updated'
          })
        }
      }
    } else if (type === 'result') {
      gotResult = true
      if (event.is_error || event.subtype !== 'success') {
        resultError =
          (typeof event.result === 'string' && event.result) || `Planner stopped: ${event.subtype}`
      }
    }
  }

  // Events are handled in order, one at a time.
  let queue = Promise.resolve()
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk
    let newline: number
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (!line) continue
      let event: Record<string, unknown>
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      queue = queue.then(() => handle(event)).catch(() => undefined)
    }
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-4000)
  })

  let finished = false
  const finish = async (spawnError: Error | null, code: number | null): Promise<void> => {
    // A failed spawn emits both 'error' and 'close'; only the first counts.
    if (finished) return
    finished = true
    await queue
    running.delete(sessionId)
    const wasStopped = stopped.delete(sessionId)
    let error = resultError
    if (wasStopped) {
      error = null
    } else if (spawnError) {
      error =
        (spawnError as NodeJS.ErrnoException).code === 'ENOENT'
          ? 'Claude Code was not found. Install it, then try again.'
          : spawnError.message
    } else if (!gotResult && code !== 0) {
      error = stderr.trim().split('\n').pop() || `Claude Code exited with code ${code}.`
    }

    emit({
      sessionId,
      kind: 'done',
      error,
      planPath: research ? null : session.planPath,
      stopped: wasStopped
    })

    // The user pressed Stop, so they already know; otherwise tell them how the turn ended.
    if (wasStopped) return
    if (error) await flagSession(root, sessionId, 'error', error)
    else if (hasQuestionsBlock(lastText)) await flagSession(root, sessionId, 'question')
    else await flagSession(root, sessionId, 'done')
  }

  child.on('error', (err) => void finish(err, null))
  child.on('close', (code) => void finish(null, code))
}
