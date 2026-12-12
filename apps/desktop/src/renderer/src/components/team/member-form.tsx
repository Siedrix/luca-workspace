import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Avatar } from '@/components/linear/bits'
import { ipcErrorMessage } from '@/lib/errors'
import { githubAvatarUser } from '@/lib/team'
import { cn } from '@/lib/utils'
import type {
  GitHubUser,
  TeamLinearUser,
  TeamMember,
  TeamMemberInput
} from '../../../../shared/types'

type Loaded<T> = { list: T[] | null; error: string | null }

/** Add or edit a team member: a nickname, a full name, a role and Linear and GitHub users (only the full name is required). */
export function MemberForm({
  member,
  onSaved,
  onCancel
}: {
  /** The member being edited; omitted when adding. */
  member?: TeamMember
  onSaved: (member: TeamMember) => void
  onCancel: () => void
}): React.JSX.Element {
  const [nickname, setNickname] = useState(member?.nickname ?? '')
  const [name, setName] = useState(member?.name ?? '')
  const [role, setRole] = useState(member?.role ?? '')
  const [linear, setLinear] = useState<TeamLinearUser | null>(member?.linear ?? null)
  const [github, setGithub] = useState<GitHubUser | null>(member?.github ?? null)
  // Used when the org member list can't be loaded: a login typed by hand, checked on save.
  const [githubText, setGithubText] = useState(member?.github?.login ?? '')
  const [linearUsers, setLinearUsers] = useState<Loaded<TeamLinearUser>>({
    list: null,
    error: null
  })
  const [orgMembers, setOrgMembers] = useState<Loaded<GitHubUser>>({ list: null, error: null })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.api
      .listLinearUsers()
      .then((list) => setLinearUsers({ list, error: null }))
      .catch((err) => {
        const msg = ipcErrorMessage(err)
        setLinearUsers({
          list: null,
          error: msg === 'Linear is not connected.' ? 'Connect Linear in the Linear section.' : msg
        })
      })
    window.api
      .listOrgMembers()
      .then((list) => setOrgMembers({ list, error: null }))
      .catch((err) => setOrgMembers({ list: null, error: ipcErrorMessage(err) }))
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !saving) onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel, saving])

  const pickLinear = (user: TeamLinearUser | null): void => {
    setLinear(user)
    if (user && !name.trim()) setName(user.name)
    if (user && !nickname.trim() && user.displayName) setNickname(user.displayName)
  }

  const githubFallback = orgMembers.error !== null

  const save = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      let gh = github
      if (githubFallback) {
        const login = githubText.trim().replace(/^@/, '')
        gh = !login
          ? null
          : login.toLowerCase() === github?.login.toLowerCase()
            ? github
            : await window.api.getGitHubUser(login)
      }
      const input: TeamMemberInput = {
        name: name.trim(),
        nickname: nickname.trim() || null,
        role: role.trim() || null,
        linear,
        github: gh
      }
      const saved = member
        ? await window.api.updateTeamMember(member.id, input)
        : await window.api.addTeamMember(input)
      onSaved(saved)
    } catch (err) {
      setError(ipcErrorMessage(err))
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-8 pt-24"
      onMouseDown={(e) => e.target === e.currentTarget && !saving && onCancel()}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={member ? 'Edit member' : 'Add member'}
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
        className="flex w-full max-w-md flex-col gap-4 rounded-xl border bg-popover p-5 text-sm shadow-lg"
      >
        <div className="flex items-center">
          <h2 className="text-base font-semibold">{member ? 'Edit member' : 'Add member'}</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label="Close"
            onClick={onCancel}
            disabled={saving}
          >
            <X />
          </Button>
        </div>

        <Field label="Nickname">
          <input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            disabled={saving}
            autoFocus
            aria-label="Nickname"
            placeholder="Ana"
            className="h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:border-ring"
          />
        </Field>

        <Field label="Full name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={saving}
            aria-label="Full name"
            placeholder="Ana López"
            className="h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:border-ring"
          />
        </Field>

        <Field label="Role">
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            disabled={saving}
            aria-label="Role"
            placeholder="Backend, Design, QA…"
            className="h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:border-ring"
          />
        </Field>

        <Field label="Linear user">
          {linearUsers.error ? (
            <p className="text-xs text-muted-foreground">{linearUsers.error}</p>
          ) : (
            <Picker
              items={linearUsers.list}
              value={linear}
              keyOf={(u) => u.id}
              matches={(u, q) =>
                [u.name, u.displayName, u.email].some((s) => s.toLowerCase().includes(q))
              }
              render={(u) => (
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar user={u} />
                  <span className="truncate">{u.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{u.email}</span>
                </span>
              )}
              onChange={pickLinear}
              disabled={saving}
            />
          )}
        </Field>

        <Field label="GitHub user">
          {githubFallback ? (
            <div className="flex flex-col gap-1">
              <input
                value={githubText}
                onChange={(e) => setGithubText(e.target.value)}
                disabled={saving}
                spellCheck={false}
                placeholder="GitHub login, or leave empty"
                aria-label="GitHub login"
                className="h-9 rounded-md border bg-background px-3 font-mono text-sm outline-none focus-visible:border-ring"
              />
              <p className="text-xs text-muted-foreground">{orgMembers.error}</p>
            </div>
          ) : (
            <Picker
              items={
                // Keep a linked user selectable even if they've left the org list.
                orgMembers.list && github && !orgMembers.list.some((m) => m.login === github.login)
                  ? [github, ...orgMembers.list]
                  : orgMembers.list
              }
              value={github}
              keyOf={(u) => u.login.toLowerCase()}
              matches={(u, q) =>
                u.login.toLowerCase().includes(q) || !!u.name?.toLowerCase().includes(q)
              }
              render={(u) => (
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar user={githubAvatarUser(u)} />
                  <span className="truncate font-mono">{u.login}</span>
                  {u.name && (
                    <span className="truncate text-xs text-muted-foreground">{u.name}</span>
                  )}
                </span>
              )}
              onChange={setGithub}
              disabled={saving}
            />
          )}
        </Field>

        {error && <p className="text-xs text-destructive">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving || !name.trim()}>
            {saving && <Loader2 className="animate-spin" />}
            {member ? 'Save' : 'Add member'}
          </Button>
        </div>
      </form>
    </div>
  )
}

function Field({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

/** A searchable single-select with a "None" option. */
function Picker<T>({
  items,
  value,
  keyOf,
  matches,
  render,
  onChange,
  disabled
}: {
  /** null while loading. */
  items: T[] | null
  value: T | null
  keyOf: (item: T) => string
  matches: (item: T, query: string) => boolean
  render: (item: T) => React.ReactNode
  onChange: (item: T | null) => void
  disabled?: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (items ?? []).filter((i) => !q || matches(i, q)).slice(0, 100)
  }, [items, query, matches])

  const choose = (item: T | null): void => {
    onChange(item)
    setOpen(false)
    setQuery('')
  }

  const selectedKey = value ? keyOf(value) : null

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-9 w-full items-center gap-2 rounded-md border bg-background px-3 text-left outline-none focus-visible:border-ring disabled:opacity-50"
      >
        <span className="min-w-0 flex-1">
          {value ? render(value) : <span className="text-muted-foreground">None</span>}
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </button>
      {open && (
        <div className="absolute top-full right-0 left-0 z-10 mt-1 flex max-h-72 flex-col overflow-hidden rounded-md border bg-popover shadow-lg">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setOpen(false)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                if (filtered[0]) choose(filtered[0])
              }
            }}
            placeholder="Search…"
            spellCheck={false}
            className="h-9 shrink-0 border-b bg-transparent px-3 text-sm outline-none"
          />
          <ul className="min-h-0 flex-1 overflow-auto py-1" role="listbox">
            <Option selected={selectedKey === null} onClick={() => choose(null)}>
              <span className="text-muted-foreground">None</span>
            </Option>
            {items === null && (
              <li className="px-3 py-2 text-muted-foreground">
                <Loader2 className="inline size-3.5 animate-spin" /> Loading…
              </li>
            )}
            {filtered.map((item) => (
              <Option
                key={keyOf(item)}
                selected={keyOf(item) === selectedKey}
                onClick={() => choose(item)}
              >
                {render(item)}
              </Option>
            ))}
            {items && filtered.length === 0 && (
              <li className="px-3 py-2 text-muted-foreground">No matches.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

function Option({
  selected,
  onClick,
  children
}: {
  selected: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <li role="option" aria-selected={selected}>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted',
          selected && 'bg-muted/60'
        )}
      >
        <span className="min-w-0 flex-1">{children}</span>
        {selected && <Check className="size-4 shrink-0" />}
      </button>
    </li>
  )
}
