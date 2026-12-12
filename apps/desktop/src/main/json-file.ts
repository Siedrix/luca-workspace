import { mkdir, rename, writeFile } from 'fs/promises'
import { dirname } from 'path'

/**
 * Writes `data` as pretty JSON to a temp file then renames it over `file`, so a crash never
 * leaves a half-written file. Creates the parent folder when `mkdirs` is set.
 */
export async function writeJsonAtomic(
  file: string,
  data: unknown,
  { mkdirs = false }: { mkdirs?: boolean } = {}
): Promise<void> {
  if (mkdirs) await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
  await rename(tmp, file)
}

// One queue per file so concurrent read-modify-writes can't overwrite each other.
const queues = new Map<string, Promise<unknown>>()

/** Runs `fn` after every earlier task queued for `file` has settled. */
export function queueFileTask<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const result = (queues.get(file) ?? Promise.resolve()).then(fn, fn)
  queues.set(
    file,
    result.catch(() => undefined)
  )
  return result
}
