import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ipcErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import type { LinearStatus } from '../../../../shared/types'

const KEYS_URL = 'https://linear.app/settings/account/security'

interface LinearKeyFormProps {
  status: LinearStatus | null
  onChange: (status: LinearStatus) => void
  className?: string
}

/** Paste a personal API key to connect, or see who's connected and disconnect. */
export function LinearKeyForm({
  status,
  onChange,
  className
}: LinearKeyFormProps): React.JSX.Element {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (action: () => Promise<LinearStatus>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onChange(await action())
      setKey('')
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (status?.connected) {
    return (
      <div className={cn('flex items-center gap-3', className)}>
        <div className="min-w-0 flex-1 text-sm">
          <p>
            Connected to <span className="font-medium">{status.organization}</span> as{' '}
            <span className="font-medium">{status.user}</span>
          </p>
          <p className="truncate text-xs text-muted-foreground">{status.email}</p>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        {status.source === 'env' ? (
          <p className="text-xs text-muted-foreground">
            From <code>LINEAR_API_KEY</code> in <code>.env</code>
          </p>
        ) : (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => run(window.api.clearLinearApiKey)}
          >
            Disconnect
          </Button>
        )}
      </div>
    )
  }

  return (
    <form
      className={cn('flex flex-col gap-3', className)}
      onSubmit={(e) => {
        e.preventDefault()
        if (key.trim()) void run(() => window.api.setLinearApiKey(key))
      }}
    >
      <p className="text-sm text-muted-foreground">
        Create a personal API key in{' '}
        <button
          type="button"
          className="text-foreground underline underline-offset-2"
          onClick={() => window.api.openExternal(KEYS_URL)}
        >
          Linear → Settings → Security &amp; access
        </button>{' '}
        and paste it here. It&apos;s stored encrypted in your keychain and only used to read Linear.
      </p>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="lin_api_…"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            className="h-9 w-full rounded-lg border bg-transparent pr-3 pl-9 font-mono text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>
        <Button type="submit" disabled={busy || !key.trim()}>
          {busy ? 'Checking…' : 'Connect'}
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </form>
  )
}
