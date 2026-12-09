import { app, BrowserWindow, Notification } from 'electron'
import { getSession } from './sessions'
import { createWindow } from './window'
import { sessionKind } from '../shared/types'
import type { AgentKind, Attention, AttentionOpen, AttentionReason, Session } from '../shared/types'

/**
 * Sessions that need a look. Kept in memory only: every source of attention is a running process
 * that dies with the app, so nothing needs to persist.
 */
const flags = new Map<string, Attention>()

/** The session on screen, as the renderer last reported it. Per app, not per window. */
let viewing: string | null = null

/**
 * Shown notifications, held until clicked or closed: otherwise Electron can garbage-collect one
 * and its click handler is lost. One per session; a newer one replaces the older.
 */
const notifications = new Map<string, Notification>()

export function agentKind(session: Pick<Session, 'phase' | 'kind'>): AgentKind {
  if (sessionKind(session) === 'research') return 'research'
  return session.phase === 'planning' ? 'planning' : 'building'
}

export function listAttention(): Attention[] {
  return [...flags.values()]
}

function emitChanged(): void {
  const list = listAttention()
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('attention:changed', list)
}

function windowFocused(): boolean {
  return BrowserWindow.getFocusedWindow() !== null
}

/** Removes a session's flag, e.g. when it is archived. Emits only if there was one. */
export function clearFlag(sessionId: string): void {
  if (flags.delete(sessionId)) emitChanged()
  notifications.get(sessionId)?.close()
}

/** The renderer reports the session on screen (null for none); its flag is cleared. */
export function setViewing(sessionId: string | null): void {
  viewing = sessionId
  // The user is looking at it; an old notification for it is just noise now.
  if (sessionId) clearFlag(sessionId)
}

const DONE_TEXT: Record<AgentKind, string> = {
  planning: 'Planner finished',
  building: 'Builder finished',
  research: 'Research finished'
}

function firstLine(text: string | undefined): string {
  return (text ?? '').trim().split('\n')[0].trim()
}

export function notificationBody(
  kind: AgentKind,
  reason: AttentionReason,
  detail?: string
): string {
  switch (reason) {
    case 'question':
      return 'Has questions for you'
    case 'permission':
      return detail ? `Needs your permission: ${firstLine(detail)}` : 'Needs your permission'
    case 'done':
      return DONE_TEXT[kind]
    case 'error':
      return `Stopped: ${firstLine(detail) || 'an error occurred'}`
  }
}

/** Brings the app to the front and asks the renderer to open the session. */
function openFromNotification(target: AttentionOpen): void {
  let win = BrowserWindow.getAllWindows()[0]
  const send = (): void => win.webContents.send('attention:open', target)
  if (!win) {
    win = createWindow()
    // A new window has no renderer listening yet.
    win.webContents.once('did-finish-load', send)
  } else {
    if (win.isMinimized()) win.restore()
    win.show()
    send()
  }
  win.focus()
  app.focus({ steal: true })
}

function notify(session: Session, attention: Attention): void {
  if (!Notification.isSupported()) return
  notifications.get(session.id)?.close()
  const notification = new Notification({
    title: session.title,
    body: notificationBody(attention.kind, attention.reason, attention.detail),
    silent: false
  })
  notifications.set(session.id, notification)
  const release = (): void => {
    if (notifications.get(session.id) === notification) notifications.delete(session.id)
  }
  notification.on('click', () => {
    release()
    openFromNotification({ sessionId: session.id, kind: attention.kind })
  })
  notification.on('close', release)
  notification.show()
}

/**
 * Records that a session finished, stopped with an error, or is waiting on the user, and tells
 * the user with a notification. Skipped when the session is on screen in a focused window.
 */
export async function flagSession(
  root: string,
  sessionId: string,
  reason: AttentionReason,
  detail?: string
): Promise<void> {
  const session = await getSession(root, sessionId).catch(() => null)
  if (!session || session.archivedAt) return
  if (windowFocused() && viewing === sessionId) return

  const attention: Attention = {
    sessionId,
    kind: agentKind(session),
    reason,
    ...(detail ? { detail } : {}),
    at: new Date().toISOString()
  }
  flags.set(sessionId, attention)
  emitChanged()
  try {
    notify(session, attention)
  } catch {
    // The sidebar dot still shows it.
  }
}

/**
 * When the window comes back into focus on a flagged session (the user had it open, switched
 * apps, and came back), they are now looking at it.
 */
export function watchAttentionFocus(): void {
  app.on('browser-window-focus', () => {
    if (viewing) setViewing(viewing)
  })
}
