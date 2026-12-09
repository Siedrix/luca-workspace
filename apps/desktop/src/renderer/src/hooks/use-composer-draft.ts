import { useCallback, useSyncExternalStore } from 'react'

/** What a composer holds before it is sent: the text and the attached files' absolute paths. */
export interface Draft {
  text: string
  files: string[]
}

const EMPTY: Draft = { text: '', files: [] }
/** How long text waits before it is written to storage; the in-memory draft updates at once. */
const TEXT_SAVE_DELAY_MS = 300

const storageKey = (key: string): string => `composer.draft:${key}`

const drafts = new Map<string, Draft>()
const listeners = new Set<() => void>()
const pendingSaves = new Map<string, ReturnType<typeof setTimeout>>()

function load(key: string): Draft {
  try {
    const raw = localStorage.getItem(storageKey(key))
    if (!raw) return EMPTY
    const parsed = JSON.parse(raw) as Partial<Draft>
    return {
      text: typeof parsed.text === 'string' ? parsed.text : '',
      files: Array.isArray(parsed.files)
        ? parsed.files.filter((f): f is string => typeof f === 'string')
        : []
    }
  } catch {
    return EMPTY
  }
}

function read(key: string): Draft {
  let draft = drafts.get(key)
  if (!draft) {
    draft = load(key)
    drafts.set(key, draft)
  }
  return draft
}

function save(key: string): void {
  const pending = pendingSaves.get(key)
  if (pending) clearTimeout(pending)
  pendingSaves.delete(key)
  const draft = drafts.get(key) ?? EMPTY
  try {
    if (!draft.text && draft.files.length === 0) localStorage.removeItem(storageKey(key))
    else localStorage.setItem(storageKey(key), JSON.stringify(draft))
  } catch {
    // Keeping drafts across restarts is a convenience; ignore storage failures.
  }
}

function saveLater(key: string): void {
  const pending = pendingSaves.get(key)
  if (pending) clearTimeout(pending)
  pendingSaves.set(
    key,
    setTimeout(() => save(key), TEXT_SAVE_DELAY_MS)
  )
}

// Don't lose the last keystrokes when the window closes inside the debounce.
window.addEventListener('beforeunload', () => {
  for (const key of [...pendingSaves.keys()]) save(key)
})

function write(key: string, next: Draft, debounce = false): void {
  drafts.set(key, next)
  if (debounce) saveLater(key)
  else save(key)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Adds files to a draft, skipping ones already attached. Usable outside the composer, e.g. by a drop zone. */
export function addDraftFiles(key: string, paths: string[]): void {
  const current = read(key)
  const files = [...new Set([...current.files, ...paths])]
  if (files.length === current.files.length) return
  write(key, { ...current, files })
}

/** Replaces a draft's text, keeping its files, e.g. to prefill a hand-off from research. */
export function setDraftText(key: string, text: string): void {
  write(key, { ...read(key), text })
}

/** Removes a draft, e.g. once its message is sent or its session archived. */
export function clearDraft(key: string): void {
  const current = drafts.get(key)
  if (current === EMPTY) return
  write(key, EMPTY)
}

/**
 * A composer's draft, kept outside the component (and in localStorage) so it survives unmounts
 * and restarts. Keys: `new:<workspacePath>` for the start box, `session:<id>` for a session chat.
 */
export function useComposerDraft(key: string): {
  draft: Draft
  setText: (text: string) => void
  setFiles: (update: (files: string[]) => string[]) => void
  addFiles: (paths: string[]) => void
  clear: () => void
} {
  const draft = useSyncExternalStore(subscribe, () => read(key))
  const setText = useCallback((text: string) => write(key, { ...read(key), text }, true), [key])
  const setFiles = useCallback(
    (update: (files: string[]) => string[]) => {
      const current = read(key)
      write(key, { ...current, files: update(current.files) })
    },
    [key]
  )
  const addFiles = useCallback((paths: string[]) => addDraftFiles(key, paths), [key])
  const clear = useCallback(() => clearDraft(key), [key])
  return { draft, setText, setFiles, addFiles, clear }
}
