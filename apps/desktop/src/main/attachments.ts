import { copyFile, mkdir, readdir, stat } from 'fs/promises'
import { basename, extname, isAbsolute, join } from 'path'
import { BrowserWindow, dialog } from 'electron'
import { getSession } from './sessions'

const MAX_FILES = 20
const MAX_BYTES = 50 * 1024 * 1024

/** A file name safe on every platform: no separators, control or shell-hostile characters. */
function safeName(name: string): string {
  const cleaned = name
    .replace(/[^\w.\- ()+@]/g, '_')
    .replace(/^\.+/, '')
    .trim()
  return cleaned || 'file'
}

/** `name`, or `name-1.ext`, `name-2.ext`, … if it is already taken. */
function uniqueName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  for (let n = 1; ; n++) {
    const candidate = `${stem}-${n}${ext}`
    if (!taken.has(candidate)) return candidate
  }
}

/**
 * Copies files the user attached into `docs/attachments/<sessionId>/` in the work folder, so the
 * planner (whose cwd is the work folder) can `Read` them. Returns the work-folder-relative paths.
 */
export async function saveAttachments(
  root: string,
  sessionId: string,
  sourcePaths: string[]
): Promise<string[]> {
  if (!(await getSession(root, sessionId))) throw new Error('That session no longer exists.')
  if (sourcePaths.length === 0) return []
  if (sourcePaths.length > MAX_FILES) {
    throw new Error(`You can attach up to ${MAX_FILES} files at a time.`)
  }

  // Check every file before copying any, so a bad one doesn't leave half the set behind.
  for (const source of sourcePaths) {
    if (!isAbsolute(source)) throw new Error(`Can't attach "${source}": not a file path.`)
    let info: Awaited<ReturnType<typeof stat>>
    try {
      info = await stat(source)
    } catch {
      throw new Error(`Can't attach "${basename(source)}": the file no longer exists.`)
    }
    if (info.isDirectory()) {
      throw new Error(`"${basename(source)}" is a folder. Attach the files inside it instead.`)
    }
    if (!info.isFile()) throw new Error(`Can't attach "${basename(source)}": not a regular file.`)
    if (info.size > MAX_BYTES) {
      throw new Error(`"${basename(source)}" is larger than 50 MB.`)
    }
  }

  const relDir = join('docs', 'attachments', sessionId)
  const dir = join(root, relDir)
  await mkdir(dir, { recursive: true })
  const taken = new Set(await readdir(dir))

  const saved: string[] = []
  for (const source of sourcePaths) {
    const name = uniqueName(safeName(basename(source)), taken)
    taken.add(name)
    await copyFile(source, join(dir, name))
    // Forward slashes: the path goes into a chat message, not a syscall.
    saved.push(`docs/attachments/${sessionId}/${name}`)
  }
  return saved
}

/** Native file picker for attachments. Empty when cancelled. */
export async function pickAttachmentFiles(win: BrowserWindow | null): Promise<string[]> {
  const options: Electron.OpenDialogOptions = {
    title: 'Attach files',
    buttonLabel: 'Attach',
    properties: ['openFile', 'multiSelections']
  }
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)
  return result.canceled ? [] : result.filePaths
}
