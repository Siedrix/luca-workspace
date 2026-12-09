/** Whether a drag carries files from disk (not text or a link). */
export function hasFiles(dataTransfer: DataTransfer | null): boolean {
  return !!dataTransfer && Array.from(dataTransfer.types).includes('Files')
}

/** Absolute paths of the dropped files. Items that aren't files on disk are left out. */
export function droppedPaths(dataTransfer: DataTransfer): string[] {
  return Array.from(dataTransfer.files)
    .map((file) => window.api.pathForFile(file))
    .filter((path) => path.length > 0)
}

/** The last segment of a path. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

/**
 * Escapes a path the way Terminal.app does on a drop: a backslash before each space or special
 * character. Safe paths stay bare.
 */
export function shellQuote(path: string): string {
  return path.replace(/[^\w@%+=:,./-]/g, '\\$&')
}

/**
 * Keeps a drop that no zone handled from making Electron navigate to the file. Zones call
 * `preventDefault` themselves, so anything still undecided here shows a "no drop" cursor.
 */
export function blockStrayFileDrops(): void {
  window.addEventListener('dragover', (e) => {
    if (e.defaultPrevented) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none'
  })
  window.addEventListener('drop', (e) => {
    if (!e.defaultPrevented) e.preventDefault()
  })
}
