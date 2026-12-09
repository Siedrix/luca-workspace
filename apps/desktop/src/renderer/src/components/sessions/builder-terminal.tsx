import { useEffect, useRef, useState } from 'react'
import { FitAddon, init, Terminal } from 'ghostty-web'
import { FileInput, Loader2, Play, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useFileDrop } from '@/hooks/use-file-drop'
import { ipcErrorMessage } from '@/lib/errors'
import { shellQuote } from '@/lib/file-drop'

/** The WASM terminal core loads once for the whole app. */
let ready: Promise<void> | null = null

/**
 * The session's builder: real Claude Code in a pty, drawn with Ghostty's terminal core. The
 * process lives in the main process, so switching sessions keeps it running; coming back
 * redraws its recent output.
 *
 * Dropping files types their quoted paths at the prompt, as in any terminal; Claude Code turns
 * image paths into attachments itself.
 */
export function BuilderTerminal({ sessionId }: { sessionId: string }): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const [status, setStatus] = useState<'starting' | 'running' | 'exited' | 'error'>('starting')
  const [error, setError] = useState<string | null>(null)
  // Bumped to start Claude Code again (resuming the conversation) after it exits.
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    let term: Terminal | null = null
    let fit: FitAddon | null = null
    const cleanups: (() => void)[] = []

    const start = async (): Promise<void> => {
      ready ??= init()
      await ready
      if (disposed) return

      term = new Terminal({
        fontSize: 13,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        cursorBlink: true,
        theme: { background: '#0a0a0a', foreground: '#e5e5e5' }
      })
      fit = new FitAddon()
      term.loadAddon(fit)
      term.open(host)
      termRef.current = term
      fit.fit()
      fit.observeResize()

      // Listen before opening, so no output between the two is lost. Output that arrives before
      // the open reply is already part of the snapshot it returns, so it is skipped.
      let attached = false
      cleanups.push(
        window.api.onBuilderEvent((event) => {
          if (event.sessionId !== sessionId || !term) return
          if (event.kind === 'data') {
            if (attached) term.write(event.data)
          } else {
            term.write(`\r\n\x1b[2m[Claude Code exited with code ${event.code}]\x1b[0m\r\n`)
            setStatus('exited')
          }
        })
      )
      const input = term.onData((data) => window.api.writeBuilder(sessionId, data))
      const resize = term.onResize(({ cols, rows }) =>
        window.api.resizeBuilder(sessionId, cols, rows)
      )
      cleanups.push(
        () => input.dispose(),
        () => resize.dispose()
      )

      const opened = await window.api.openBuilder(sessionId, term.cols, term.rows)
      if (disposed) return
      if (opened.output) term.write(opened.output)
      attached = true
      setStatus('running')
      term.focus()
    }

    start().catch((err) => {
      if (disposed) return
      setError(ipcErrorMessage(err))
      setStatus('error')
    })

    return () => {
      disposed = true
      termRef.current = null
      for (const cleanup of cleanups) cleanup()
      fit?.dispose()
      term?.dispose()
      host.replaceChildren()
    }
  }, [sessionId, attempt])

  const { dragging, handlers } = useFileDrop((paths) => {
    window.api.writeBuilder(sessionId, `${paths.map(shellQuote).join(' ')} `)
    termRef.current?.focus()
  }, status === 'running')

  const restart = (): void => {
    setError(null)
    setStatus('starting')
    setAttempt((n) => n + 1)
  }

  return (
    <div {...handlers} className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[#0a0a0a]">
      <div ref={hostRef} className="min-h-0 flex-1 overflow-hidden p-2" />
      {dragging && (
        <div className="pointer-events-none absolute inset-2 flex items-center justify-center gap-2 rounded-lg border-2 border-dashed border-white/30 bg-white/5 text-sm text-neutral-300">
          <FileInput className="size-4" /> Drop to insert the file paths
        </div>
      )}
      {status === 'starting' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Starting Claude Code…
        </div>
      )}
      {(status === 'exited' || status === 'error') && (
        <div className="flex shrink-0 items-center gap-3 border-t px-4 py-2 text-sm">
          {status === 'error' && <TriangleAlert className="size-4 shrink-0 text-destructive" />}
          <p className="min-w-0 flex-1 truncate text-muted-foreground">
            {error ?? 'Claude Code stopped. Resume to pick up the same conversation.'}
          </p>
          <Button size="sm" variant="secondary" onClick={restart}>
            <Play /> Resume
          </Button>
        </div>
      )}
    </div>
  )
}
