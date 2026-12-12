import { useEffect, useRef, useState } from 'react'
import { GitBranchPlus, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usePlan } from '@/hooks/use-plan'
import { ipcErrorMessage } from '@/lib/errors'
import type { Session } from '../../../../shared/types'

const PREFIXES = 'feat|fix|chore|refactor|docs'

/** `some-words` from free text: lowercase ASCII, at most six words. */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .split('-')
    .filter(Boolean)
    .slice(0, 6)
    .join('-')
}

/**
 * The branch name to suggest until Haiku's arrives, or when it can't be had. In order: a branch the plan sets for itself (`Branch: feat/x`), the
 * plan file's name without its date (`2026-12-09-builder-branch-gate.md` → `builder-branch-gate`),
 * the plan's heading up to a colon, then the session title. Branch names merely mentioned in the
 * plan (examples, test steps) are not used.
 */
function suggestBranch(
  title: string,
  planPath: string | undefined,
  plan: string | undefined
): string {
  const named = plan?.match(
    new RegExp(`\\bbranch(?: name)?\\s*[:=]\\s*\`?((?:${PREFIXES})/[\\w.-]*\\w)`, 'i')
  )
  if (named) return named[1]
  const heading = plan?.match(/^#\s+(.+)$/m)?.[1].split(/:|\s[—–-]\s/)[0]
  const file = planPath
    ?.split('/')
    .pop()
    ?.replace(/\.md$/i, '')
    .replace(/^\d{4}-\d{2}-\d{2}-?/, '')
  const slug = slugify(file ?? '') || slugify(heading ?? '') || slugify(title)
  const prefix = /^(fix|bug|hotfix)\b/i.test(heading ?? title) ? 'fix' : 'feat'
  return `${prefix}/${slug || 'session'}`
}

/**
 * Header button that hands a building session to you: its branch moves into the repo checkout
 * under a real name, with uncommitted files and the Claude Code conversation.
 */
export function MoveToBranch({
  session,
  onMoved
}: {
  session: Session
  onMoved: () => Promise<void>
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState<string | null>(null)
  // Haiku's name: undefined until asked, 'naming' while it thinks, null when it had none.
  const [aiName, setAiName] = useState<string | null | 'naming' | undefined>(undefined)
  const [moving, setMoving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { plan } = usePlan(session.id, session.planPath)
  const boxRef = useRef<HTMLDivElement>(null)
  const branch =
    name ??
    (aiName && aiName !== 'naming' ? aiName : null) ??
    suggestBranch(session.title, session.planPath ?? undefined, plan?.content)

  // Haiku names the branch the first time the box opens; your own typing always wins.
  const toggleOpen = (): void => {
    setOpen((v) => !v)
    if (aiName !== undefined) return
    setAiName('naming')
    window.api
      .suggestBranchName(session.id)
      .then(setAiName)
      .catch(() => setAiName(null))
  }
  const naming = aiName === 'naming' && name === null

  // Close on a click outside or Escape, unless a move is running.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!moving && !boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !moving) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, moving])

  const move = async (): Promise<void> => {
    if (!branch.trim() || moving) return
    setMoving(true)
    setError(null)
    try {
      await window.api.moveToBranch({ sessionId: session.id, branch: branch.trim() })
      setOpen(false)
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setMoving(false)
    }
    // Re-read either way: a partly done move may still have changed the session.
    await onMoved()
  }

  return (
    <div ref={boxRef} className="relative">
      <Button variant="outline" size="sm" onClick={toggleOpen}>
        <GitBranchPlus /> Move to branch
      </Button>
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void move()
          }}
          className="absolute top-full right-0 z-20 mt-2 flex w-96 flex-col gap-3 rounded-xl border bg-popover p-4 text-sm shadow-lg"
        >
          <div>
            <p className="font-medium">Move to a regular branch</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Moves <code className="font-mono">{session.branch}</code> into your{' '}
              <span className="font-medium text-foreground">{session.repo}</span> checkout under
              this name and switches it there, with any uncommitted files. The worktree is removed
              and Claude Code resumes in the repo. The checkout must have no uncommitted changes.
            </p>
          </div>
          <input
            value={branch}
            onChange={(e) => setName(e.target.value)}
            disabled={moving}
            autoFocus
            spellCheck={false}
            aria-label="Branch name"
            className="h-9 rounded-md border bg-background px-3 font-mono text-sm outline-none focus-visible:border-ring"
          />
          {naming && (
            <p className="-mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" /> Haiku is naming the branch…
            </p>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={moving}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={moving || !branch.trim()}>
              {moving ? <Loader2 className="animate-spin" /> : <GitBranchPlus />}
              {moving ? 'Moving…' : 'Move'}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
