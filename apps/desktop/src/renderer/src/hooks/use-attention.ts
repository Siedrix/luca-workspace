import { useSyncExternalStore } from 'react'
import type { Attention } from '../../../shared/types'

/**
 * Sessions that need a look, as the main process reports them. One app-wide subscription; the
 * main process sends the full list on every change.
 */
let flags = new Map<string, Attention>()
const listeners = new Set<() => void>()
let subscribed = false

function set(list: Attention[]): void {
  flags = new Map(list.map((a) => [a.sessionId, a]))
  for (const listener of listeners) listener()
}

function ensureSubscribed(): void {
  if (subscribed) return
  subscribed = true
  // A hot reload re-runs this module; drop the previous copy's listener.
  const holder = window as unknown as { __attentionUnsubscribe?: () => void }
  holder.__attentionUnsubscribe?.()
  holder.__attentionUnsubscribe = window.api.onAttentionChanged(set)
  void window.api
    .listAttention()
    .then(set)
    .catch(() => {})
}

function subscribe(listener: () => void): () => void {
  ensureSubscribed()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Flags by session id. A new Map whenever the list changes. */
export function useAttention(): Map<string, Attention> {
  return useSyncExternalStore(subscribe, () => flags)
}
