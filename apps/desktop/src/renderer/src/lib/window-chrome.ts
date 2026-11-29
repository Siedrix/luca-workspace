/**
 * On macOS the window has no title bar: the app's own headers are the drag region, and the
 * traffic lights appear over the top-left corner on hover (see `src/main/window-chrome.ts`).
 */
export const hiddenTitleBar = window.electron?.process.platform === 'darwin'

/** Drag the window from this element (no-op where the OS draws a title bar). */
export const dragRegion = hiddenTitleBar ? '[-webkit-app-region:drag]' : ''

/** Keep this element clickable inside a drag region. */
export const noDragRegion = hiddenTitleBar ? '[-webkit-app-region:no-drag]' : ''

/**
 * Left padding for a top-of-window header: wide enough on macOS to keep its content clear of the
 * traffic lights' hover corner, `fallback` elsewhere.
 */
export function trafficLightGutter(fallback: string): string {
  return hiddenTitleBar ? 'pl-20' : fallback
}
