import { dragRegion, hiddenTitleBar } from '@/lib/window-chrome'

/** An invisible strip along the top edge to drag the window by, for pages without a top bar. */
export function WindowDragStrip(): React.JSX.Element | null {
  if (!hiddenTitleBar) return null
  return <div aria-hidden className={`fixed inset-x-0 top-0 z-50 h-8 ${dragRegion}`} />
}
