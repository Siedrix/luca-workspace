import { useCallback, useEffect, useState } from 'react'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: string
}

const key = (sessionId: string): string => `session-chat:${sessionId}`

/**
 * Planning chat history lives in localStorage per session (as in Raven), not in
 * `.workspace.json`. A cleared profile loses the conversation; the session record survives.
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

export function appendChat(
  sessionId: string,
  message: Omit<ChatMessage, 'id' | 'createdAt'>
): void {
  const next = [
    ...readChat(sessionId),
    { ...message, id: crypto.randomUUID(), createdAt: new Date().toISOString() }
  ]
  try {
    localStorage.setItem(key(sessionId), JSON.stringify(next))
  } catch {
    // Storage full or blocked: the message is lost, but the session still works.
  }
}

export function useSessionChat(sessionId: string): {
  messages: ChatMessage[]
  send: (text: string) => void
} {
  const [state, setState] = useState(() => ({ sessionId, messages: readChat(sessionId) }))

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reload when the session changes
    setState({ sessionId, messages: readChat(sessionId) })
  }, [sessionId])

  const send = useCallback(
    (text: string) => {
      appendChat(sessionId, { role: 'user', text })
      setState({ sessionId, messages: readChat(sessionId) })
    },
    [sessionId]
  )

  const messages = state.sessionId === sessionId ? state.messages : readChat(sessionId)
  return { messages, send }
}
