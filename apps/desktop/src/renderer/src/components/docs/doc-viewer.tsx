import { useMemo } from 'react'
import DOMPurify from 'dompurify'
import type { Components } from 'react-markdown'
import { ExternalLink, FileQuestionMark, Loader2, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Markdown } from '@/components/markdown'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import type { OpenDoc } from '@/hooks/use-docs'
import { docUrl } from '../../../../shared/types'

/** Matches `https:`, `mailto:`, `data:`… */
const HAS_SCHEME = /^[a-z][a-z\d+.-]*:/i

/**
 * Resolves a relative link in the doc at `from` (both relative to docs/), e.g.
 * `plans/a.md` + `../runbooks/b.md` → `runbooks/b.md`. Null when it climbs out of docs/.
 */
function resolveDocLink(from: string, href: string): string | null {
  const target = href.split(/[?#]/)[0]
  if (!target) return null
  let decoded: string
  try {
    decoded = decodeURIComponent(target)
  } catch {
    decoded = target
  }
  const parts = decoded.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const segment of decoded.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (parts.length === 0) return null
      parts.pop()
    } else parts.push(segment)
  }
  return parts.length ? parts.join('/') : null
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function openExternal(href: string): void {
  if (/^https?:\/\//i.test(href)) {
    window.api.openExternal(href.replace(/^http:/i, 'https:')).catch(() => undefined)
  }
}

/** The Markdown typographic scale, applied to mammoth's plain HTML. */
const DOC_HTML = cn(
  'text-sm leading-relaxed break-words',
  '[&_h1]:mt-6 [&_h1]:mb-3 [&_h1]:text-2xl [&_h1]:font-semibold [&_h1]:tracking-tight [&_h1:first-child]:mt-0',
  '[&_h2]:mt-6 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2:first-child]:mt-0',
  '[&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:text-base [&_h3]:font-semibold',
  '[&_h4]:mt-4 [&_h4]:mb-1 [&_h4]:text-sm [&_h4]:font-semibold',
  '[&_p]:my-3 [&_p:first-child]:mt-0',
  '[&_ul]:my-3 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-6 [&_li]:pl-1 [&_li]:marker:text-muted-foreground',
  '[&_a]:font-medium [&_a]:underline [&_a]:underline-offset-4 [&_strong]:font-semibold',
  '[&_table]:my-4 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_th]:border [&_th]:bg-muted/50 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-medium',
  '[&_td_p]:my-1 [&_th_p]:my-1',
  '[&_img]:my-3 [&_img]:h-auto [&_img]:max-w-full [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground'
)

const READING_COLUMN = 'mx-auto max-w-3xl px-8 py-6'

interface DocViewerProps {
  path: string
  doc: OpenDoc | null
  /** Opens another doc (relative to docs/) in the viewer. */
  onNavigate: (path: string) => void
}

/** Preview of one file in docs/: a header with its path and the rendered content below. */
export function DocViewer({ path, doc, onNavigate }: DocViewerProps): React.JSX.Element {
  const content = doc?.content ?? null
  const open = (): void => {
    window.api.openDoc(path).catch(() => undefined)
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-3 border-b px-4">
        <p className="min-w-0 flex-1 truncate text-sm" title={path}>
          {path.split('/').map((part, i, all) => (
            <span key={i}>
              {i > 0 && <span className="px-1.5 text-muted-foreground/60">/</span>}
              <span className={i === all.length - 1 ? 'font-medium' : 'text-muted-foreground'}>
                {part}
              </span>
            </span>
          ))}
        </p>
        {content && (
          <span
            className="shrink-0 text-xs text-muted-foreground"
            title={new Date(content.modifiedAt).toLocaleString()}
          >
            Modified {relativeTime(new Date(content.modifiedAt).toISOString())}
          </span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={open}
          aria-label="Open in default app"
          title="Open in default app"
        >
          <ExternalLink />
        </Button>
      </div>

      {/* Keyed on the path: a new file starts at the top, a re-read keeps the scroll position. */}
      <div key={path} className="min-h-0 flex-1 overflow-auto">
        {doc?.error ? (
          <Centered>
            <TriangleAlert className="size-5 text-destructive" />
            <p className="text-sm">{doc.error}</p>
          </Centered>
        ) : !content ? (
          <Centered>
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </Centered>
        ) : (
          <DocBody content={content} onNavigate={onNavigate} onOpen={open} />
        )}
      </div>
    </div>
  )
}

function DocBody({
  content,
  onNavigate,
  onOpen
}: {
  content: NonNullable<OpenDoc['content']>
  onNavigate: (path: string) => void
  onOpen: () => void
}): React.JSX.Element {
  switch (content.kind) {
    case 'markdown':
      return (
        <div className={READING_COLUMN}>
          <MarkdownDoc path={content.path} text={content.text} onNavigate={onNavigate} />
        </div>
      )
    case 'text':
      return (
        <pre className="min-h-full p-4 font-mono text-xs leading-relaxed whitespace-pre">
          {content.text}
        </pre>
      )
    case 'docx':
      return (
        <div className={READING_COLUMN}>
          <DocxHtml html={content.html} />
        </div>
      )
    case 'image':
      return (
        <div className="flex min-h-full items-center justify-center p-6">
          <img src={content.dataUrl} alt={content.path} className="max-w-full" />
        </div>
      )
    case 'pdf':
      return (
        <iframe
          key={content.modifiedAt}
          src={docUrl(content.path)}
          title={content.path}
          className="block size-full border-0"
        />
      )
    case 'unsupported':
    case 'too-large':
      return (
        <Centered>
          <FileQuestionMark className="size-6 text-muted-foreground" />
          <div>
            <p className="text-sm font-medium">{content.path.split('/').pop()}</p>
            <p className="text-xs text-muted-foreground">
              {formatSize(content.size)} ·{' '}
              {content.kind === 'too-large'
                ? 'Too large to preview'
                : 'No preview for this file type'}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={onOpen}>
            <ExternalLink /> Open in default app
          </Button>
        </Centered>
      )
  }
}

function Centered({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      {children}
    </div>
  )
}

function MarkdownDoc({
  path,
  text,
  onNavigate
}: {
  path: string
  text: string
  onNavigate: (path: string) => void
}): React.JSX.Element {
  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => (
        <a
          href={href}
          className="font-medium text-foreground underline underline-offset-4 hover:text-muted-foreground"
          onClick={(event) => {
            event.preventDefault()
            if (!href || href.startsWith('#')) return
            if (HAS_SCHEME.test(href)) return openExternal(href)
            const target = resolveDocLink(path, href)
            if (target) onNavigate(target)
          }}
        >
          {children}
        </a>
      ),
      // Relative images come from docs/ through the luca-doc: protocol.
      img: ({ src, alt }) => {
        const url =
          typeof src === 'string' && src && !HAS_SCHEME.test(src) ? resolveDocLink(path, src) : null
        const resolved = url ? docUrl(url) : typeof src === 'string' ? src : undefined
        return <img src={resolved} alt={alt ?? ''} className="my-3 max-w-full" />
      }
    }),
    [path, onNavigate]
  )
  return <Markdown components={components}>{text}</Markdown>
}

function DocxHtml({ html }: { html: string }): React.JSX.Element {
  // DOMPurify drops scripts, event handlers and javascript: URLs; data: images stay.
  const clean = useMemo(() => DOMPurify.sanitize(html, { USE_PROFILES: { html: true } }), [html])
  return (
    <div
      className={DOC_HTML}
      dangerouslySetInnerHTML={{ __html: clean }}
      onClick={(event) => {
        const link = (event.target as HTMLElement).closest('a')
        if (!link) return
        event.preventDefault()
        const href = link.getAttribute('href') ?? ''
        if (href.startsWith('#')) {
          // Footnote and bookmark links inside the document.
          const id = href.slice(1)
          event.currentTarget
            .querySelector(`[id="${CSS.escape(id)}"]`)
            ?.scrollIntoView({ block: 'center' })
        } else openExternal(href)
      }}
    />
  )
}
