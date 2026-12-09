import { Paperclip } from 'lucide-react'

/** Covers a pane while files are held over it. Put it in a `relative` drop zone. */
export function DropOverlay(): React.JSX.Element {
  return (
    <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center gap-2 rounded-lg border-2 border-dashed border-ring/60 bg-background/70 text-sm font-medium text-muted-foreground backdrop-blur-[1px]">
      <Paperclip className="size-4" /> Drop files to attach
    </div>
  )
}
