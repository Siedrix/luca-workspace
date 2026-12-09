import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { cn } from '@/lib/utils'

/** react-markdown passes its syntax-tree `node` to each element; keep it out of the DOM. */
function clean<T extends { node?: unknown }>(props: T): Omit<T, 'node'> {
  const copy = { ...props }
  delete copy.node
  return copy
}

/** Element styles for planner replies and plans, using the app's theme tokens. */
const components: Components = {
  h1: (p) => (
    <h1 className="mt-6 mb-3 text-2xl font-semibold tracking-tight first:mt-0" {...clean(p)} />
  ),
  h2: (p) => <h2 className="mt-6 mb-2 text-lg font-semibold first:mt-0" {...clean(p)} />,
  h3: (p) => <h3 className="mt-5 mb-2 text-base font-semibold first:mt-0" {...clean(p)} />,
  h4: (p) => <h4 className="mt-4 mb-1 text-sm font-semibold first:mt-0" {...clean(p)} />,
  p: (p) => <p className="my-3 first:mt-0 last:mb-0" {...clean(p)} />,
  ul: (p) => (
    <ul className="my-3 list-disc space-y-1 pl-6 marker:text-muted-foreground" {...clean(p)} />
  ),
  ol: (p) => (
    <ol className="my-3 list-decimal space-y-1 pl-6 marker:text-muted-foreground" {...clean(p)} />
  ),
  li: (p) => <li className="pl-1" {...clean(p)} />,
  a: (p) => (
    <a
      className="font-medium text-foreground underline underline-offset-4 hover:text-muted-foreground"
      target="_blank"
      rel="noreferrer"
      {...clean(p)}
    />
  ),
  strong: (p) => <strong className="font-semibold" {...clean(p)} />,
  blockquote: (p) => (
    <blockquote className="my-3 border-l-2 pl-4 text-muted-foreground" {...clean(p)} />
  ),
  hr: () => <hr className="my-6 border-border" />,
  table: (p) => (
    <div className="my-4 overflow-x-auto rounded-lg border">
      <table className="w-full border-collapse text-sm" {...clean(p)} />
    </div>
  ),
  thead: (p) => <thead className="bg-muted/50" {...clean(p)} />,
  th: (p) => <th className="border-b px-3 py-2 text-left font-medium" {...clean(p)} />,
  td: (p) => (
    <td className="border-b px-3 py-2 align-top [tr:last-child_&]:border-b-0" {...clean(p)} />
  ),
  pre: (p) => (
    <pre
      className="my-3 overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed [&_code]:bg-transparent [&_code]:p-0"
      {...clean(p)}
    />
  ),
  code: (p) => (
    <code
      {...clean(p)}
      className={cn('rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em]', p.className)}
    />
  )
}

export function Markdown({
  children,
  className,
  components: overrides
}: {
  children: string
  className?: string
  /** Replaces the default renderer for some elements (e.g. `a` or `img`) in this instance only. */
  components?: Components
}): React.JSX.Element {
  return (
    <div className={cn('text-sm leading-relaxed break-words', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={overrides ? { ...components, ...overrides } : components}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
