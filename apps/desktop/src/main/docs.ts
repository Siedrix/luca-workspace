import { watch, type FSWatcher } from 'fs'
import { open, readdir, readFile, realpath, stat } from 'fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'path'
import { BrowserWindow, protocol, shell } from 'electron'
import mammoth from 'mammoth'
import { DOCS_FOLDER } from './workspace'
import { DOC_PROTOCOL, type DocContent, type DocsNode, type DocsTree } from '../shared/types'

/** Files above this size get a "too large to preview" card instead of a preview. */
const MAX_PREVIEW_BYTES = 10 * 1024 * 1024

/** How much of an unknown file is checked for NUL bytes to decide whether it is text. */
const SNIFF_BYTES = 8 * 1024

const MARKDOWN = new Set(['.md', '.markdown'])

/** Text extensions and the language shown for them (null: plain text). */
const TEXT: Record<string, string | null> = {
  '.txt': null,
  '.log': null,
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.toml': 'toml',
  '.csv': 'csv',
  '.tsv': 'tsv',
  '.xml': 'xml',
  '.html': 'html',
  '.htm': 'html',
  '.css': 'css',
  '.sql': 'sql',
  '.sh': 'shell',
  '.bash': 'shell',
  '.zsh': 'shell',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.py': 'python',
  '.rb': 'ruby',
  '.go': 'go',
  '.env': null,
  '.ini': null
}

const IMAGES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
}

/** Content types for files served through the `luca-doc:` protocol. */
const SERVED_TYPES: Record<string, string> = {
  ...IMAGES,
  '.pdf': 'application/pdf'
}

/** Hidden entries (.DS_Store, .git, …) and Office lock files (~$report.docx) are not docs. */
function isIgnored(name: string): boolean {
  return name.startsWith('.') || name.startsWith('~$')
}

/** The work folder's top-level docs folder (matched case-insensitively), or null. */
export async function docsRootOf(root: string): Promise<string | null> {
  try {
    const entries = await readdir(root, { withFileTypes: true })
    const entry = entries.find((e) => e.isDirectory() && e.name.toLowerCase() === DOCS_FOLDER)
    return entry ? join(root, entry.name) : null
  } catch {
    return null
  }
}

function inside(parent: string, child: string): boolean {
  return child.startsWith(parent.endsWith(sep) ? parent : parent + sep)
}

/**
 * Resolves `rel` (relative to `docs/`) to a real path inside the docs folder. Rejects absolute
 * paths, `..` escapes and symlinks that point outside `docs/`.
 */
export async function docPathIn(
  root: string,
  rel: unknown
): Promise<{ absolute: string; path: string }> {
  const docsRoot = await docsRootOf(root)
  if (!docsRoot) throw new Error('This work folder has no docs folder.')
  if (typeof rel !== 'string' || rel === '' || isAbsolute(rel) || rel.includes('\0')) {
    throw new Error('Not a path inside docs/.')
  }
  const absolute = resolve(docsRoot, rel)
  if (!inside(docsRoot, absolute)) throw new Error('Not a path inside docs/.')

  let real: string
  try {
    real = await realpath(absolute)
  } catch {
    throw new Error('This file was moved or deleted.')
  }
  if (!inside(await realpath(docsRoot), real)) throw new Error('Not a path inside docs/.')
  return { absolute: real, path: relative(docsRoot, absolute).split(sep).join('/') }
}

function sortNodes(nodes: DocsNode[]): DocsNode[] {
  return nodes.sort((a, b) =>
    a.kind !== b.kind
      ? a.kind === 'folder'
        ? -1
        : 1
      : a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
  )
}

async function walk(dir: string, prefix: string): Promise<DocsNode[]> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const nodes = await Promise.all(
    entries
      .filter((e) => !isIgnored(e.name))
      .map(async (entry): Promise<DocsNode | null> => {
        const absolute = join(dir, entry.name)
        const path = prefix ? `${prefix}/${entry.name}` : entry.name
        // Symlinked folders are skipped (they could loop); symlinked files are listed and
        // checked against docs/ when read.
        if (entry.isDirectory()) {
          return { kind: 'folder', name: entry.name, path, children: await walk(absolute, path) }
        }
        if (!entry.isFile() && !entry.isSymbolicLink()) return null
        try {
          const info = await stat(absolute)
          if (!info.isFile()) return null
          return { kind: 'file', name: entry.name, path, size: info.size, modifiedAt: info.mtimeMs }
        } catch {
          return null
        }
      })
  )
  return sortNodes(nodes.filter((n): n is DocsNode => n !== null))
}

export async function listDocs(root: string): Promise<DocsTree | null> {
  const docsRoot = await docsRootOf(root)
  if (!docsRoot) return null
  return { root: docsRoot, children: await walk(docsRoot, '') }
}

async function looksBinary(absolute: string): Promise<boolean> {
  const file = await open(absolute, 'r')
  try {
    const buffer = Buffer.alloc(SNIFF_BYTES)
    const { bytesRead } = await file.read(buffer, 0, SNIFF_BYTES, 0)
    return buffer.subarray(0, bytesRead).includes(0)
  } finally {
    await file.close()
  }
}

export async function readDoc(root: string, rel: unknown): Promise<DocContent> {
  const { absolute, path } = await docPathIn(root, rel)
  const info = await stat(absolute)
  if (!info.isFile()) throw new Error('Not a file.')
  const base = { path, modifiedAt: info.mtimeMs }
  const ext = extname(path).toLowerCase()

  if (ext === '.pdf') return { kind: 'pdf', ...base }
  if (info.size > MAX_PREVIEW_BYTES) return { kind: 'too-large', ...base, size: info.size }

  if (MARKDOWN.has(ext))
    return { kind: 'markdown', ...base, text: await readFile(absolute, 'utf8') }
  if (ext in TEXT) {
    return { kind: 'text', ...base, text: await readFile(absolute, 'utf8'), language: TEXT[ext] }
  }
  if (ext in IMAGES) {
    const data = await readFile(absolute)
    return {
      kind: 'image',
      ...base,
      dataUrl: `data:${IMAGES[ext]};base64,${data.toString('base64')}`
    }
  }
  if (ext === '.docx') {
    // Images come out as data: URLs; files linked from the docx are never read.
    const { value } = await mammoth.convertToHtml(
      { buffer: await readFile(absolute) },
      { externalFileAccess: false }
    )
    return { kind: 'docx', ...base, html: value }
  }
  if (!(await looksBinary(absolute))) {
    return { kind: 'text', ...base, text: await readFile(absolute, 'utf8'), language: null }
  }
  return { kind: 'unsupported', ...base, size: info.size }
}

export async function openDoc(root: string, rel: unknown): Promise<void> {
  const { absolute } = await docPathIn(root, rel)
  const error = await shell.openPath(absolute)
  if (error) throw new Error(error)
}

// --- luca-doc: protocol -------------------------------------------------------------------

/** Must run before the app is ready. */
export function registerDocSchemeAsPrivileged(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: DOC_PROTOCOL, privileges: { standard: true, secure: true, stream: true } }
  ])
}

/**
 * Serves `luca-doc://docs/<path>` from the current work folder's docs/, only for paths that pass
 * `docPathIn`. Used for PDFs (in an iframe) and relative images in Markdown.
 */
export function handleDocProtocol(getRoot: () => Promise<string | null>): void {
  protocol.handle(DOC_PROTOCOL, async (request) => {
    try {
      const url = new URL(request.url)
      const root = await getRoot()
      if (url.hostname !== 'docs' || !root) return new Response(null, { status: 404 })
      const rel = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
      const { absolute } = await docPathIn(root, rel)
      const type = SERVED_TYPES[extname(absolute).toLowerCase()]
      if (!type) return new Response(null, { status: 415 })
      return new Response(await readFile(absolute), { headers: { 'Content-Type': type } })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}

// --- Watching -----------------------------------------------------------------------------

/** Wait this long after the last change before telling the renderer, so saves arrive as one. */
const DEBOUNCE_MS = 200

let watcher: FSWatcher | null = null
let timer: NodeJS.Timeout | null = null
/** Changed paths since the last notification; null means "unknown, refresh everything". */
let pending: Set<string> | null = new Set()

function notify(paths: string[] | null): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('docs:changed', paths)
  }
}

function queue(path: string | null): void {
  if (path === null) pending = null
  else pending?.add(path)
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    const paths = pending ? [...pending] : null
    pending = new Set()
    notify(paths)
  }, DEBOUNCE_MS)
}

export function unwatchDocs(): void {
  watcher?.close()
  watcher = null
  if (timer) clearTimeout(timer)
  timer = null
  pending = new Set()
}

/**
 * Watches the work folder's docs/ recursively and sends `docs:changed` to every window. Only one
 * watch runs at a time. Without a docs folder, watches the work folder for one to appear.
 */
export async function watchDocs(root: string): Promise<void> {
  unwatchDocs()
  const docsRoot = await docsRootOf(root)
  const onError = (): void => {
    unwatchDocs()
    notify(null)
  }

  if (!docsRoot) {
    const current = watch(root, (_event, filename) => {
      if (filename?.toString().toLowerCase() !== DOCS_FOLDER) return
      notify(null)
      // Switch to watching the new docs folder, unless another watch replaced this one.
      if (watcher === current) void watchDocs(root).catch(() => undefined)
    })
    current.on('error', onError)
    watcher = current
    return
  }

  const current = watch(docsRoot, { recursive: true }, (_event, filename) => {
    if (!filename) return queue(null)
    const path = filename.toString().split(sep).join('/')
    if (path.split('/').some(isIgnored)) return
    queue(path)
  })
  current.on('error', onError)
  watcher = current
}
