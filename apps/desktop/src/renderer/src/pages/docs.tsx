import { FileText, FolderX, Loader2, RefreshCw, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { DocsTree } from '@/components/docs/docs-tree'
import { DocViewer } from '@/components/docs/doc-viewer'
import { useDocs } from '@/hooks/use-docs'

/** The work folder's docs/: a file tree on the left, the selected file's preview on the right. */
export function Docs(): React.JSX.Element {
  const { tree, treeError, expanded, toggle, selected, select, doc, gone, refresh } = useDocs()

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-65 shrink-0 flex-col border-r">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b pr-2 pl-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-semibold">Docs</h1>
            {tree && (
              <p className="truncate font-mono text-xs text-muted-foreground" title={tree.root}>
                {tree.root}
              </p>
            )}
          </div>
          <Button variant="ghost" size="icon-sm" onClick={refresh} aria-label="Refresh">
            <RefreshCw />
          </Button>
        </div>

        {treeError && (
          <p role="alert" className="flex items-start gap-2 p-3 text-xs text-destructive">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> {treeError}
          </p>
        )}
        {tree === undefined ? (
          <div className="flex justify-center py-8">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </div>
        ) : tree && tree.children.length > 0 ? (
          <ScrollArea className="min-h-0 flex-1">
            <div className="px-2">
              <DocsTree
                nodes={tree.children}
                expanded={expanded}
                selected={selected}
                onToggle={toggle}
                onSelect={select}
              />
            </div>
          </ScrollArea>
        ) : tree ? (
          <p className="p-4 text-sm text-muted-foreground">The docs folder is empty.</p>
        ) : null}
      </aside>

      {tree === null ? (
        <EmptyState icon={FolderX} text="This work folder has no docs/ folder" />
      ) : selected ? (
        <DocViewer path={selected} doc={doc} onNavigate={select} />
      ) : gone ? (
        <EmptyState icon={TriangleAlert} text="This file was moved or deleted" detail={gone} />
      ) : (
        <EmptyState icon={FileText} text="Select a file to read it" />
      )}
    </div>
  )
}

function EmptyState({
  icon: Icon,
  text,
  detail
}: {
  icon: typeof FileText
  text: string
  detail?: string
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-muted-foreground">
      <Icon className="size-6" />
      <p className="text-sm">{text}</p>
      {detail && <p className="max-w-full truncate font-mono text-xs">{detail}</p>}
    </div>
  )
}
