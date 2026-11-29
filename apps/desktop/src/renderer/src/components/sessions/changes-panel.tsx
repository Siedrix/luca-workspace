import { AlertTriangle, CheckCircle2, CloudUpload, GitCommit, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { changesSummary } from '@/lib/changes'
import type { BranchStatus, ChangedFile } from '../../../../shared/types'

/** What a porcelain code means, for the file list. */
function describe(code: string): { label: string; className: string } {
  if (code === '??') return { label: 'U', className: 'text-emerald-500' }
  if (code.includes('U')) return { label: '!', className: 'text-destructive' }
  if (code.includes('D')) return { label: 'D', className: 'text-destructive' }
  if (code.includes('A')) return { label: 'A', className: 'text-emerald-500' }
  if (code.includes('R')) return { label: 'R', className: 'text-sky-500' }
  return { label: 'M', className: 'text-amber-500' }
}

function FileRow({ file }: { file: ChangedFile }): React.JSX.Element {
  const { label, className } = describe(file.code)
  const staged = file.code[0] !== ' ' && file.code !== '??'
  return (
    <li className="flex items-center gap-2 py-1 font-mono text-xs" title={file.code}>
      <span className={cn('w-3 shrink-0 text-center font-semibold', className)}>{label}</span>
      <span className="min-w-0 flex-1 truncate">{file.path}</span>
      {staged && <span className="shrink-0 text-[10px] text-muted-foreground">staged</span>}
    </li>
  )
}

/**
 * Side panel beside the builder terminal: what the session branch holds locally versus origin,
 * so nothing is left out of a PR or a QA push by mistake.
 */
export function ChangesPanel({
  status,
  error,
  refreshing,
  onRefresh,
  onClose
}: {
  status: BranchStatus | null
  error: string | null
  refreshing: boolean
  onRefresh: () => void
  onClose: () => void
}): React.JSX.Element {
  const summary = changesSummary(status)
  const unpushed = status?.commits.filter((c) => !c.pushed).length ?? 0

  return (
    <aside className="flex w-[46%] min-w-80 shrink-0 flex-col border-l bg-card">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <GitCommit className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">Changes</p>
          <p className="truncate font-mono text-[11px] text-muted-foreground">
            {status ? `${status.branch}${status.base ? ` · since ${status.base}` : ''}` : '…'}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Fetch origin and refresh"
          aria-label="Fetch origin and refresh"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCw className={cn(refreshing && 'animate-spin')} />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close changes" onClick={onClose}>
          <X />
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 text-sm">
        {error && <p className="mb-4 text-xs text-destructive">{error}</p>}
        {!status ? (
          !error && <p className="text-muted-foreground">Reading the branch…</p>
        ) : (
          <div className="flex flex-col gap-6">
            <div
              className={cn(
                'flex gap-2 rounded-lg border p-3 text-xs',
                summary.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10'
                  : 'border-amber-500/30 bg-amber-500/10'
              )}
            >
              {summary.ok ? (
                <>
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                  <span>
                    {status.commits.length
                      ? 'Everything is committed and on origin.'
                      : 'No commits on this branch yet, and nothing uncommitted.'}
                  </span>
                </>
              ) : (
                <>
                  <AlertTriangle className="size-4 shrink-0 text-amber-500" />
                  <ul className="flex flex-col gap-1">
                    {summary.lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            <section>
              <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Uncommitted · {status.checkedOut ? status.files.length : '?'}
              </h3>
              {!status.checkedOut ? (
                <p className="text-xs text-muted-foreground">
                  The repo checkout is on another branch, so its uncommitted files aren&apos;t this
                  branch&apos;s.
                </p>
              ) : status.files.length ? (
                <ul>
                  {status.files.map((f) => (
                    <FileRow key={f.path} file={f} />
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">Working tree clean.</p>
              )}
            </section>

            <section>
              <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Commits · {status.commits.length}
                {unpushed > 0 && <span className="text-amber-500"> · {unpushed} not pushed</span>}
              </h3>
              {status.commits.length ? (
                <ul className="flex flex-col">
                  {status.commits.map((c) => (
                    <li key={c.sha} className="flex items-start gap-2 border-b py-2 last:border-0">
                      <span
                        className="mt-0.5 shrink-0"
                        title={c.pushed ? 'On origin' : 'Not pushed yet'}
                      >
                        {c.pushed ? (
                          <CheckCircle2 className="size-3.5 text-emerald-500" />
                        ) : (
                          <CloudUpload className="size-3.5 text-amber-500" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate">{c.subject}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {c.sha.slice(0, 7)} · {c.author} · {relativeTime(c.date)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">No commits since main.</p>
              )}
            </section>
          </div>
        )}
      </div>
    </aside>
  )
}
