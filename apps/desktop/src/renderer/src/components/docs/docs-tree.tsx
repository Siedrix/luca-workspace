import {
  ChevronRight,
  File,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  Folder,
  FolderOpen
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { DocsNode } from '../../../../shared/types'

const ICONS: Record<string, typeof File> = {
  md: FileText,
  markdown: FileText,
  txt: FileText,
  pdf: FileText,
  docx: FileType,
  doc: FileType,
  png: FileImage,
  jpg: FileImage,
  jpeg: FileImage,
  gif: FileImage,
  webp: FileImage,
  svg: FileImage,
  csv: FileSpreadsheet,
  tsv: FileSpreadsheet,
  xlsx: FileSpreadsheet,
  xls: FileSpreadsheet,
  json: FileCode,
  yaml: FileCode,
  yml: FileCode,
  xml: FileCode,
  html: FileCode,
  sql: FileCode,
  sh: FileCode,
  ts: FileCode,
  js: FileCode
}

function fileIcon(name: string): typeof File {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
  return ICONS[ext] ?? File
}

interface DocsTreeProps {
  nodes: DocsNode[]
  expanded: Set<string>
  selected: string | null
  onToggle: (folder: string) => void
  onSelect: (path: string) => void
}

/** Collapsible tree of docs/: click a folder to toggle it, a file to open it. */
export function DocsTree(props: DocsTreeProps): React.JSX.Element {
  return (
    <ul className="py-2" role="tree" aria-label="Docs">
      <Rows {...props} depth={0} />
    </ul>
  )
}

function Rows({ nodes, depth, ...props }: DocsTreeProps & { depth: number }): React.JSX.Element {
  const { expanded, selected, onToggle, onSelect } = props
  return (
    <>
      {nodes.map((node) => {
        const open = node.kind === 'folder' && expanded.has(node.path)
        const active = node.kind === 'file' && node.path === selected
        const Icon = node.kind === 'folder' ? (open ? FolderOpen : Folder) : fileIcon(node.name)
        return (
          <li
            key={node.path}
            role="treeitem"
            aria-expanded={node.kind === 'folder' ? open : undefined}
            aria-selected={node.kind === 'file' ? active : undefined}
          >
            <button
              type="button"
              onClick={() => (node.kind === 'folder' ? onToggle(node.path) : onSelect(node.path))}
              aria-current={active ? 'page' : undefined}
              title={node.path}
              style={{ paddingLeft: `${8 + depth * 14}px` }}
              className={cn(
                'flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                active
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
            >
              {node.kind === 'folder' ? (
                <ChevronRight
                  className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
                />
              ) : (
                <span className="w-3.5 shrink-0" />
              )}
              <Icon className="size-4 shrink-0" />
              <span className="truncate">{node.name}</span>
            </button>
            {open && node.children.length > 0 && (
              <ul role="group">
                <Rows {...props} nodes={node.children} depth={depth + 1} />
              </ul>
            )}
          </li>
        )
      })}
    </>
  )
}
