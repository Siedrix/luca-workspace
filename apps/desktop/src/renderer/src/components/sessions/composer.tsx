import { useEffect, useRef, useState } from 'react'
import { ArrowUp, File, Loader2, Paperclip, Square, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useComposerDraft } from '@/hooks/use-composer-draft'
import { useFileDrop } from '@/hooks/use-file-drop'
import { fileName } from '@/lib/file-drop'
import { cn } from '@/lib/utils'

interface ComposerProps {
  /** Where the draft is kept, so it survives unmounts and restarts. See `useComposerDraft`. */
  draftKey: string
  placeholder: string
  /** `files` are absolute paths of attached files, copied into the work folder by the sender. */
  onSend: (text: string, files: string[]) => Promise<void> | void
  disabled?: boolean
  /** A reply is on its way: sending is blocked and the button stops it instead. */
  busy?: boolean
  onStop?: () => void
  /** Extra controls on the left of the bottom row, e.g. a picker. */
  footer?: React.ReactNode
  autoFocus?: boolean
  /** False when a parent pane takes the drops (into the same draft), so the box doesn't too. */
  dropZone?: boolean
  className?: string
}

/**
 * Claude-style message box: Enter sends, Shift+Enter adds a line. Files can be dropped on it or
 * picked with the paperclip; they show as chips until sent.
 */
export function Composer({
  draftKey,
  placeholder,
  onSend,
  disabled,
  busy,
  onStop,
  footer,
  autoFocus,
  dropZone = true,
  className
}: ComposerProps): React.JSX.Element {
  const {
    draft: { text, files },
    setText,
    setFiles,
    addFiles,
    clear
  } = useComposerDraft(draftKey)
  const [sending, setSending] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Start typing after a restored or prefilled draft (e.g. a hand-off from research), not before it.
  useEffect(() => {
    const box = textareaRef.current
    if (!box || !box.value) return
    box.setSelectionRange(box.value.length, box.value.length)
    // Only on mount: later edits are the user's.
  }, [])
  const canSend = (text.trim().length > 0 || files.length > 0) && !disabled && !busy && !sending
  const canAttach = !disabled && !sending

  const { dragging, handlers } = useFileDrop(addFiles, canAttach && dropZone)

  const pick = async (): Promise<void> => {
    addFiles(await window.api.pickAttachments())
  }

  const send = async (): Promise<void> => {
    if (!canSend) return
    setSending(true)
    try {
      await onSend(text.trim(), files)
      clear()
    } catch {
      // The caller shows the error; the draft and its files are kept to try again.
    } finally {
      setSending(false)
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
      {...(dropZone ? handlers : {})}
      className={cn(
        'relative flex flex-col gap-2 rounded-2xl border bg-card p-3 shadow-sm transition-colors focus-within:border-ring/60',
        dragging && 'border-ring ring-[3px] ring-ring/40',
        className
      )}
    >
      {dropZone && dragging && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-card/85 text-sm font-medium text-muted-foreground">
          <Paperclip className="mr-2 size-4" /> Drop files to attach
        </div>
      )}
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {files.map((path) => (
            <li
              key={path}
              title={path}
              className="flex h-7 max-w-56 items-center gap-1.5 rounded-md border bg-muted/50 pr-1 pl-2 text-xs"
            >
              <File className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">{fileName(path)}</span>
              <button
                type="button"
                onClick={() => setFiles((current) => current.filter((p) => p !== path))}
                disabled={sending}
                aria-label={`Remove ${fileName(path)}`}
                className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void send()
          }
        }}
        placeholder={placeholder}
        rows={3}
        autoFocus={autoFocus}
        disabled={sending}
        className="field-sizing-content max-h-64 min-h-16 w-full resize-none bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => void pick()}
            disabled={!canAttach}
            aria-label="Attach files"
            title="Attach files"
          >
            <Paperclip />
          </Button>
          {footer}
        </div>
        {busy && onStop ? (
          <Button type="button" size="icon" variant="secondary" onClick={onStop} aria-label="Stop">
            <Square className="fill-current" />
          </Button>
        ) : (
          <Button type="submit" size="icon" disabled={!canSend} aria-label="Send">
            {sending ? <Loader2 className="animate-spin" /> : <ArrowUp />}
          </Button>
        )}
      </div>
    </form>
  )
}
