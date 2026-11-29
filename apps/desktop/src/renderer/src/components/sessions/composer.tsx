import { useState } from 'react'
import { ArrowUp, Loader2, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface ComposerProps {
  placeholder: string
  onSend: (text: string) => Promise<void> | void
  disabled?: boolean
  /** A reply is on its way: sending is blocked and the button stops it instead. */
  busy?: boolean
  onStop?: () => void
  /** Extra controls on the left of the bottom row, e.g. a picker. */
  footer?: React.ReactNode
  autoFocus?: boolean
  className?: string
}

/** Claude-style message box: Enter sends, Shift+Enter adds a line. */
export function Composer({
  placeholder,
  onSend,
  disabled,
  busy,
  onStop,
  footer,
  autoFocus,
  className
}: ComposerProps): React.JSX.Element {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const canSend = text.trim().length > 0 && !disabled && !busy && !sending

  const send = async (): Promise<void> => {
    if (!canSend) return
    setSending(true)
    try {
      await onSend(text.trim())
      setText('')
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
      className={cn(
        'flex flex-col gap-2 rounded-2xl border bg-card p-3 shadow-sm transition-colors focus-within:border-ring/60',
        className
      )}
    >
      <textarea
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
        <div className="flex min-w-0 flex-1 items-center gap-2">{footer}</div>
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
