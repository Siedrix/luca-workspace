import { mkdirSync, watch, type FSWatcher } from 'fs'
import { open, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { app } from 'electron'
import { flagSession } from './attention'
import { loadSettings } from './settings'
import type { AttentionReason } from '../shared/types'

/**
 * The builder is interactive Claude Code in a pty, so the app learns what it is doing through
 * Claude Code hooks passed per process with `--settings`. Each hook appends its event JSON as one
 * line to the session's hook file (`LUCA_HOOK_FILE` in the pty's env, so the command needs no
 * path quoting), which this module watches. The user's own settings are not touched.
 */

/** Session ids are UUIDs; anything else in the folder is ignored. */
const SESSION_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/

export function hooksDir(): string {
  return join(app.getPath('userData'), 'hooks')
}

export function hookFile(sessionId: string): string {
  return join(hooksDir(), `${sessionId}.jsonl`)
}

/** Appends the hook's stdin as one line. Prints nothing and exits 0, so Claude Code carries on. */
const APPEND = 'cat >> "$LUCA_HOOK_FILE"; echo >> "$LUCA_HOOK_FILE"'
const append = [{ type: 'command', command: APPEND }]

/**
 * Inline settings for the builder. `idle_prompt` is left out on purpose: it repeats `Stop` a
 * minute later.
 */
export const BUILDER_HOOK_SETTINGS = JSON.stringify({
  hooks: {
    Stop: [{ hooks: append }],
    Notification: [{ matcher: 'permission_prompt|elicitation_dialog', hooks: append }],
    PreToolUse: [{ matcher: 'AskUserQuestion', hooks: append }]
  }
})

/** What a hook line means for the user, or null when it means nothing. */
export function hookAttention(
  event: Record<string, unknown>
): { reason: AttentionReason; detail?: string } | null {
  switch (event.hook_event_name) {
    case 'Stop':
      return { reason: 'done' }
    case 'Notification': {
      const message = typeof event.message === 'string' ? event.message.trim() : ''
      if (event.notification_type === 'permission_prompt') {
        return { reason: 'permission', ...(message ? { detail: message } : {}) }
      }
      if (event.notification_type === 'elicitation_dialog') return { reason: 'question' }
      return null
    }
    case 'PreToolUse':
      return event.tool_name === 'AskUserQuestion' ? { reason: 'question' } : null
    default:
      return null
  }
}

/** Splits new bytes into JSON objects, skipping blank and bad lines. */
export function parseHookLines(text: string): Record<string, unknown>[] {
  const events: Record<string, unknown>[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const value = JSON.parse(line)
      if (value && typeof value === 'object' && !Array.isArray(value)) events.push(value)
    } catch {
      // A bad line is skipped.
    }
  }
  return events
}

/** How far each hook file has been read. */
const offsets = new Map<string, number>()
/** Bytes after the last newline, kept until the rest of the line arrives. */
const partial = new Map<string, string>()
/** Reads in progress per file, so two change events don't read the same bytes. */
const reading = new Map<string, Promise<void>>()

let watcher: FSWatcher | null = null

/** Empties a session's hook file before its builder spawns, so old lines aren't replayed. */
export async function resetHookFile(sessionId: string): Promise<void> {
  await reading.get(sessionId)
  await writeFile(hookFile(sessionId), '')
  offsets.set(sessionId, 0)
  partial.delete(sessionId)
}

/** Deletes a session's hook file, e.g. once it is archived. */
export async function removeHookFile(sessionId: string): Promise<void> {
  await reading.get(sessionId)
  offsets.delete(sessionId)
  partial.delete(sessionId)
  await rm(hookFile(sessionId), { force: true })
}

/** The bytes added to a session's hook file since the last read, or null if none. */
async function readChunk(sessionId: string): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    handle = await open(hookFile(sessionId), 'r')
    const { size } = await handle.stat()
    let offset = offsets.get(sessionId) ?? 0
    // Truncated since the last read: start over.
    if (size < offset) {
      offset = 0
      partial.delete(sessionId)
    }
    if (size === offset) return null
    const buffer = Buffer.alloc(size - offset)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset)
    offsets.set(sessionId, offset + bytesRead)
    return buffer.subarray(0, bytesRead).toString('utf8')
  } catch {
    return null
  } finally {
    await handle?.close().catch(() => undefined)
  }
}

async function readNew(sessionId: string): Promise<void> {
  const chunk = await readChunk(sessionId)
  if (!chunk) return
  const text = (partial.get(sessionId) ?? '') + chunk
  const end = text.lastIndexOf('\n')
  partial.set(sessionId, text.slice(end + 1))
  if (end < 0) return

  const { workspacePath } = await loadSettings()
  if (!workspacePath) return
  for (const event of parseHookLines(text.slice(0, end))) {
    const attention = hookAttention(event)
    // flagSession checks the session exists and isn't archived.
    if (attention) await flagSession(workspacePath, sessionId, attention.reason, attention.detail)
  }
}

function onChange(file: string | null): void {
  const match = file ? SESSION_FILE.exec(file) : null
  if (!match) return
  const sessionId = match[1]
  const previous = reading.get(sessionId) ?? Promise.resolve()
  const next = previous.then(() => readNew(sessionId)).catch(() => undefined)
  reading.set(sessionId, next)
  void next.then(() => {
    if (reading.get(sessionId) === next) reading.delete(sessionId)
  })
}

/** Starts watching the hooks folder. Called at app ready, before any builder can spawn. */
export function watchBuilderHooks(): void {
  if (watcher) return
  try {
    mkdirSync(hooksDir(), { recursive: true })
    watcher = watch(hooksDir(), (_event, file) => onChange(file ? String(file) : null))
    watcher.on('error', () => undefined)
  } catch {
    // Without the watcher the builder simply raises no notifications.
    watcher = null
  }
}

export function unwatchBuilderHooks(): void {
  watcher?.close()
  watcher = null
}
