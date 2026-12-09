import { access, readFile } from 'fs/promises'
import { join } from 'path'

/** The command that installs a worktree's dependencies; `label` is the command line to display. */
export interface SetupCommand {
  cmd: string
  args: string[]
  label: string
}

type Manager = 'pnpm' | 'npm' | 'yarn' | 'bun'

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

/** The `packageManager` field (`pnpm@9.1.0`, …), if it names one we know. */
function declaredManager(pkg: unknown): Manager | null {
  const field = (pkg as { packageManager?: unknown } | null)?.packageManager
  if (typeof field !== 'string') return null
  const name = field.trim().split('@')[0]
  return name === 'pnpm' || name === 'npm' || name === 'yarn' || name === 'bun' ? name : null
}

/** Lockfiles in the order they are checked; the first one present picks the manager. */
const LOCKFILES: [string, Manager][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm']
]

/**
 * How to install the dependencies of the Node repo checked out at `worktree`, or null when it has
 * no root `package.json`. The `packageManager` field wins over lockfiles, since some repos carry
 * more than one lockfile. Only reads files; runs nothing.
 */
export async function setupCommand(worktree: string): Promise<SetupCommand | null> {
  let raw: string
  try {
    raw = await readFile(join(worktree, 'package.json'), 'utf8')
  } catch {
    return null
  }
  let pkg: unknown = null
  try {
    pkg = JSON.parse(raw)
  } catch {
    // A broken package.json: still try to install, so the error shows in the terminal.
  }

  let manager = declaredManager(pkg)
  if (!manager) {
    for (const [file, owner] of LOCKFILES) {
      if (await exists(join(worktree, file))) {
        manager = owner
        break
      }
    }
  }

  let args: string[]
  switch (manager) {
    case 'pnpm':
      args = ['install', '--frozen-lockfile', '--prefer-offline']
      break
    case 'yarn':
      args = (await exists(join(worktree, '.yarnrc.yml')))
        ? ['install', '--immutable']
        : ['install', '--frozen-lockfile']
      break
    case 'bun':
      args = ['install', '--frozen-lockfile']
      break
    default:
      manager = 'npm'
      args = (await exists(join(worktree, 'package-lock.json')))
        ? ['ci', '--prefer-offline', '--no-audit', '--no-fund']
        : ['install', '--no-audit', '--no-fund']
  }
  return { cmd: manager, args, label: [manager, ...args].join(' ') }
}
