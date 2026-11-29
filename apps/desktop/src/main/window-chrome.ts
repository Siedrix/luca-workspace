import { BrowserWindow, screen } from 'electron'

/** Where the traffic lights sit, centred in the 48px top bar. */
export const TRAFFIC_LIGHT_POSITION = { x: 16, y: 18 }

/** The top-left corner that reveals the traffic lights; matches the renderer's gutter. */
const HOVER_ZONE = { width: 80, height: 48 }

const POLL_MS = 60

/**
 * Hides the macOS traffic lights and shows them only while the cursor is in the top-left corner.
 *
 * The cursor is polled from the main process instead of tracked with DOM events: the top bar is a
 * window drag region, which swallows mouse events, and the native buttons sit above the page, so
 * moving onto them would read as leaving the corner and hide them under the cursor.
 */
export function hideTrafficLightsUntilHover(win: BrowserWindow): void {
  if (process.platform !== 'darwin') return

  let visible = false
  const setVisible = (next: boolean): void => {
    if (next === visible || win.isDestroyed()) return
    visible = next
    win.setWindowButtonVisibility(next)
  }

  win.setWindowButtonVisibility(false)

  const timer = setInterval(() => {
    if (win.isDestroyed() || !win.isVisible() || win.isMinimized()) return
    // In full screen macOS shows the buttons in the menu-bar overlay; leave them alone.
    if (win.isFullScreen()) return
    const cursor = screen.getCursorScreenPoint()
    const bounds = win.getBounds()
    const x = cursor.x - bounds.x
    const y = cursor.y - bounds.y
    setVisible(x >= 0 && y >= 0 && x < HOVER_ZONE.width && y < HOVER_ZONE.height)
  }, POLL_MS)

  win.on('enter-full-screen', () => {
    visible = true
    win.setWindowButtonVisibility(true)
  })
  win.on('leave-full-screen', () => {
    visible = false
    win.setWindowButtonVisibility(false)
  })
  win.on('closed', () => clearInterval(timer))
}
