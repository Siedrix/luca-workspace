import { useCallback, useEffect, useRef, useState } from 'react'
import { ipcErrorMessage } from '@/lib/errors'
import type { DocContent, DocsNode, DocsTree } from '../../../shared/types'

const EXPANDED_KEY = 'docs.expanded'
const SELECTED_KEY = 'docs.selected'

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

function save(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Remembering the tree state is a convenience; ignore storage failures.
  }
}

function findFile(nodes: DocsNode[], path: string): DocsNode | null {
  for (const node of nodes) {
    if (node.path === path) return node.kind === 'file' ? node : null
    if (node.kind === 'folder' && path.startsWith(node.path + '/')) {
      return findFile(node.children, path)
    }
  }
  return null
}

/** `a/b/c.md` → `['a', 'a/b']`. */
function ancestors(path: string): string[] {
  const parts = path.split('/').slice(0, -1)
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
}

export interface OpenDoc {
  path: string
  content: DocContent | null
  error: string | null
}

export interface DocsState {
  /** undefined while loading; null when the work folder has no docs/ folder. */
  tree: DocsTree | null | undefined
  treeError: string | null
  expanded: Set<string>
  toggle: (folder: string) => void
  selected: string | null
  /** Selects a file and expands the folders above it. */
  select: (path: string | null) => void
  /** The selected file's preview, once read; stays on screen while it is re-read. */
  doc: OpenDoc | null
  /** Set when the selected file disappeared from disk. */
  gone: string | null
  refresh: () => void
}

/**
 * The docs tree, the selected file and its preview. Watches docs/ while mounted, re-fetches the
 * tree on every change and re-reads the open file when it is among the changed paths.
 */
export function useDocs(): DocsState {
  const [tree, setTree] = useState<DocsTree | null | undefined>(undefined)
  const [treeError, setTreeError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string> | null>(() => {
    const saved = load<string[] | null>(EXPANDED_KEY, null)
    return saved ? new Set(saved) : null
  })
  const [selected, setSelected] = useState<string | null>(() => load(SELECTED_KEY, null))
  const [doc, setDoc] = useState<OpenDoc | null>(null)
  const [gone, setGone] = useState<string | null>(null)
  const selectedRef = useRef(selected)

  const updateExpanded = useCallback((update: (current: Set<string>) => Set<string>) => {
    setExpanded((current) => {
      const next = update(current ?? new Set())
      save(EXPANDED_KEY, [...next])
      return next
    })
  }, [])

  const setSelection = useCallback((path: string | null) => {
    selectedRef.current = path
    setSelected(path)
    save(SELECTED_KEY, path)
  }, [])

  const readDoc = useCallback((path: string) => {
    window.api
      .readDoc(path)
      .then((content) => {
        if (selectedRef.current === path) setDoc({ path, content, error: null })
      })
      .catch((err) => {
        if (selectedRef.current === path) {
          setDoc({ path, content: null, error: ipcErrorMessage(err) })
        }
      })
  }, [])

  const loadTree = useCallback(
    (initial: boolean) => {
      window.api
        .listDocs()
        .then((next) => {
          setTree(next)
          setTreeError(null)
          // First visit: open the top-level folders.
          setExpanded(
            (current) =>
              current ??
              new Set(next?.children.filter((n) => n.kind === 'folder').map((n) => n.path))
          )
          const current = selectedRef.current
          if (current && !(next && findFile(next.children, current))) {
            // A selection remembered from an earlier run is dropped quietly.
            if (!initial) setGone(current)
            setSelection(null)
          }
        })
        .catch((err) => {
          setTree((current) => current ?? null)
          setTreeError(ipcErrorMessage(err))
        })
    },
    [setSelection]
  )

  const select = useCallback(
    (path: string | null) => {
      setGone(null)
      if (path === selectedRef.current) return
      setSelection(path)
      if (path) updateExpanded((current) => new Set([...current, ...ancestors(path)]))
    },
    [setSelection, updateExpanded]
  )

  const toggle = useCallback(
    (folder: string) =>
      updateExpanded((current) => {
        const next = new Set(current)
        if (!next.delete(folder)) next.add(folder)
        return next
      }),
    [updateExpanded]
  )

  useEffect(() => {
    if (selected) readDoc(selected)
  }, [selected, readDoc])

  useEffect(() => {
    loadTree(true)
    window.api.watchDocs().catch(() => undefined)
    const off = window.api.onDocsChanged((paths) => {
      loadTree(false)
      const current = selectedRef.current
      if (
        current &&
        (paths === null || paths.some((p) => p === current || current.startsWith(p + '/')))
      ) {
        readDoc(current)
      }
    })
    return () => {
      off()
      window.api.unwatchDocs().catch(() => undefined)
    }
  }, [loadTree, readDoc])

  const refresh = useCallback(() => {
    loadTree(false)
    if (selectedRef.current) readDoc(selectedRef.current)
  }, [loadTree, readDoc])

  return {
    tree,
    treeError,
    expanded: expanded ?? new Set(),
    toggle,
    selected,
    select,
    doc: doc && doc.path === selected ? doc : null,
    gone,
    refresh
  }
}
