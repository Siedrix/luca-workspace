import { useCallback, useSyncExternalStore } from 'react'
import { ipcErrorMessage } from '@/lib/errors'
import type { PlannerEvent } from '../../../shared/types'

export interface ChatMessage {
  id: string
  /** `note` is a quiet status line from the app, e.g. "Stopped". */
  /** `artifact` is a plan the planner wrote; `text` holds its path. */
  role: 'user' | 'assistant' | 'note' | 'command' | 'artifact'
  text: string
  /** Extra detail, e.g. "wrote" or "updated" for an artifact. */
  label?: string
  createdAt: string
}

const key = (sessionId: string): string => `session-chat:${sessionId}`

/**
 * Planning chat history lives in localStorage per session (as in Raven), not in
 * `.workspace.json`. A cleared profile loses the conversation; the session record and Claude
 * Code's own transcript survive.
 */
export function readChat(sessionId: string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(key(sessionId))
    const data: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(data) ? (data as ChatMessage[]) : []
  } catch {
    return []
  }
}

/** Adds a message. A message whose `id` is already stored is skipped, so repeats never show twice. */
export function appendChat(
  sessionId: string,
  message: Omit<ChatMessage, 'id' | 'createdAt'> & { id?: string }
): void {
  const current = readChat(sessionId)
  if (message.id && current.some((m) => m.id === message.id)) return
  const next = [
    ...current,
    { ...message, id: message.id ?? crypto.randomUUID(), createdAt: new Date().toISOString() }
  ]
  try {
    localStorage.setItem(key(sessionId), JSON.stringify(next))
  } catch {
    // Storage full or blocked: the message is lost, but the session still works.
  }
  notify()
}

// ---- Live planner state, shared by every view -------------------------------------------

interface Live {
  running: boolean
  activity: string | null
  error: string | null
}

const IDLE: Live = { running: false, activity: null, error: null }
const live = new Map<string, Live>()
const listeners = new Set<() => void>()
const doneListeners = new Set<(event: PlannerEvent) => void>()
const planListeners = new Set<(sessionId: string, path: string) => void>()
let version = 0
let subscribed = false

function notify(): void {
  version++
  for (const listener of listeners) listener()
}

function setLive(sessionId: string, patch: Partial<Live>): void {
  live.set(sessionId, { ...(live.get(sessionId) ?? IDLE), ...patch })
  notify()
}

/**
 * One app-wide subscription. Each event names its session, so a reply that finishes after you
 * switch sessions still lands in the right chat.
 */
function ensureSubscribed(): void {
  if (subscribed) return
  subscribed = true
  // A hot reload re-runs this module; drop the previous copy's listener so events aren't handled twice.
  const holder = window as unknown as { __plannerUnsubscribe?: () => void }
  holder.__plannerUnsubscribe?.()
  holder.__plannerUnsubscribe = window.api.onPlannerEvent((event) => {
    if (event.kind === 'text') {
      appendChat(event.sessionId, { id: event.id, role: 'assistant', text: event.text })
    } else if (event.kind === 'command') {
      appendChat(event.sessionId, { id: event.id, role: 'command', text: event.text })
    } else if (event.kind === 'plan') {
      appendChat(event.sessionId, {
        id: event.id,
        role: 'artifact',
        text: event.path,
        label: event.action
      })
      for (const listener of planListeners) listener(event.sessionId, event.path)
    } else if (event.kind === 'activity') {
      setLive(event.sessionId, { running: true, activity: event.text })
    } else {
      if (event.stopped)
        appendChat(event.sessionId, { role: 'note', text: 'You stopped this reply.' })
      setLive(event.sessionId, { running: false, activity: null, error: event.error })
      for (const listener of doneListeners) listener(event)
    }
  })
  // Turns started before this page loaded (e.g. after a reload) are still running.
  void window.api.runningPlanners().then((ids) => {
    for (const id of ids) setLive(id, { running: true })
  })
}

/** Called when any planner turn ends, e.g. to re-read sessions after a plan was linked. */
export function onPlannerDone(listener: (event: PlannerEvent) => void): () => void {
  ensureSubscribed()
  doneListeners.add(listener)
  return () => doneListeners.delete(listener)
}

/** Called each time the planner writes or edits a plan, for any session. */
export function onPlanChanged(listener: (sessionId: string, path: string) => void): () => void {
  ensureSubscribed()
  planListeners.add(listener)
  return () => planListeners.delete(listener)
}

function subscribe(listener: () => void): () => void {
  ensureSubscribed()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Sends `text` to the session's planner. The user message is saved first.
 *
 * `files` (absolute paths) are copied into the work folder first and listed under the message,
 * so the planner can `Read` them. If copying fails nothing is sent: the error shows in the chat
 * and the promise rejects, so the composer keeps the draft.
 */
export async function sendToPlanner(
  sessionId: string,
  text: string,
  files: string[] = []
): Promise<void> {
  let saved: string[] = []
  if (files.length > 0) {
    try {
      saved = await window.api.saveAttachments(sessionId, files)
    } catch (err) {
      setLive(sessionId, { error: ipcErrorMessage(err) })
      throw err
    }
  }
  const message = withAttachments(text, saved)
  if (!message) return
  appendChat(sessionId, { role: 'user', text: message })
  setLive(sessionId, { running: true, activity: null, error: null })
  try {
    await window.api.sendPlannerMessage(sessionId, message)
  } catch (err) {
    setLive(sessionId, { running: false, error: ipcErrorMessage(err) })
  }
}

const ATTACHED_HEADER = 'Attached files:'

/** `text` plus an "Attached files:" list of work-folder-relative paths. */
function withAttachments(text: string, paths: string[]): string {
  if (paths.length === 0) return text
  const block = [ATTACHED_HEADER, ...paths.map((p) => `- ${p}`)].join('\n')
  return text ? `${text}\n\n${block}` : block
}

/** Splits a user message into its text and the attachment paths `withAttachments` added. */
export function splitAttachments(message: string): { text: string; files: string[] } {
  const at = message.lastIndexOf(ATTACHED_HEADER)
  if (at === -1 || (at > 0 && !message.slice(0, at).endsWith('\n\n'))) {
    return { text: message, files: [] }
  }
  const lines = message
    .slice(at + ATTACHED_HEADER.length)
    .split('\n')
    .filter(Boolean)
  if (!lines.every((line) => line.startsWith('- docs/attachments/'))) {
    return { text: message, files: [] }
  }
  return { text: message.slice(0, at).trimEnd(), files: lines.map((line) => line.slice(2)) }
}

export function useSessionChat(sessionId: string): {
  messages: ChatMessage[]
  running: boolean
  activity: string | null
  error: string | null
  send: (text: string, files?: string[]) => Promise<void>
  stop: () => void
} {
  // `version` changes on every chat or live update; the reads below are cheap.
  useSyncExternalStore(subscribe, () => version)
  const state = live.get(sessionId) ?? IDLE

  const send = useCallback(
    (text: string, files: string[] = []) => sendToPlanner(sessionId, text, files),
    [sessionId]
  )
  const stop = useCallback(() => void window.api.stopPlanner(sessionId), [sessionId])

  return { messages: readChat(sessionId), ...state, send, stop }
}
