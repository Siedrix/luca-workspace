import { ArrowLeft, ChevronRight, ExternalLink, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface Crumb {
  label: string
  /** Missing on the last crumb, the page you're on. */
  onClick?: () => void
}

/** The header of a detail view: back, breadcrumbs, refresh and Open in Linear. */
export function DetailHeader({
  crumbs,
  onBack,
  url,
  loading,
  onReload
}: {
  crumbs: Crumb[]
  onBack: () => void
  url: string | null
  loading: boolean
  onReload: () => void
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-2 border-b px-4 py-2">
      <Button variant="ghost" size="icon" aria-label="Back" onClick={onBack}>
        <ArrowLeft />
      </Button>
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-sm">
        {crumbs.map((c, i) => (
          <span key={i} className="flex min-w-0 items-center gap-1">
            {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
            {c.onClick ? (
              <button
                type="button"
                onClick={c.onClick}
                className="truncate text-muted-foreground hover:text-foreground"
              >
                {c.label}
              </button>
            ) : (
              <span className="truncate font-medium">{c.label}</span>
            )}
          </span>
        ))}
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh"
          onClick={onReload}
          disabled={loading}
        >
          <RefreshCw className={cn(loading && 'animate-spin')} />
        </Button>
        {url && (
          <Button variant="ghost" size="sm" onClick={() => window.api.openExternal(url)}>
            <ExternalLink /> Open in Linear
          </Button>
        )}
      </div>
    </div>
  )
}

/** Main column and a properties panel on the right. */
export function DetailBody({
  children,
  aside
}: {
  children: React.ReactNode
  aside: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-w-0 flex-1 overflow-auto">
        <div className="mx-auto flex max-w-4xl flex-col gap-6 px-8 py-8">{children}</div>
      </div>
      <aside className="w-72 shrink-0 overflow-auto border-l px-5 py-6">{aside}</aside>
    </div>
  )
}

export function SectionTitle({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <h2 className="text-sm font-medium text-muted-foreground">{children}</h2>
}
