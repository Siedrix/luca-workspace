import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { WorkFolderPicker } from '@/components/work-folder-picker'
import { LinearKeyForm } from '@/components/linear/linear-key-form'
import { ipcErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { dragRegion, noDragRegion, trafficLightGutter } from '@/lib/window-chrome'
import type { AppSettings, LinearStatus } from '../../../shared/types'

interface SettingsProps {
  settings: AppSettings
  onSaved: (settings: AppSettings) => void
  onClose: () => void
}

export function Settings({ settings, onSaved, onClose }: SettingsProps): React.JSX.Element {
  const [folder, setFolder] = useState(settings.workspacePath)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [linear, setLinear] = useState<LinearStatus | null>(null)

  useEffect(() => {
    // A stored key Linear now rejects shows as disconnected, so it can be replaced.
    window.api
      .linearStatus()
      .then(setLinear)
      .catch(() => setLinear({ connected: false }))
  }, [])

  const dirty = folder !== settings.workspacePath

  const save = async (): Promise<void> => {
    if (!folder) return
    setSaving(true)
    setError(null)
    try {
      onSaved(await window.api.setWorkspacePath(folder))
    } catch (err) {
      setError(ipcErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="flex h-screen flex-col">
      <header
        className={cn(
          'flex items-center gap-2 border-b py-3 pr-4',
          trafficLightGutter('pl-4'),
          dragRegion
        )}
      >
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Back"
          className={noDragRegion}
        >
          <ArrowLeft />
        </Button>
        <h1 className="text-lg font-semibold">Settings</h1>
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-6 p-8">
        <section className="flex flex-1 flex-col gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-medium">Work folder</h2>
            <p className="text-sm text-muted-foreground">
              The folder that holds your git repositories. The app&apos;s data is stored in{' '}
              <code>.workspace.json</code> in that folder; switching folders creates a new file
              there and leaves the old one untouched.
            </p>
          </div>
          <Separator />
          <WorkFolderPicker value={folder} onChange={setFolder} showContents={false} />
        </section>

        <section className="flex flex-col gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-medium">Linear</h2>
            <p className="text-sm text-muted-foreground">
              Connect with a personal API key to see your initiatives in the Linear tab.
            </p>
          </div>
          <Separator />
          {linear ? (
            <LinearKeyForm status={linear} onChange={setLinear} />
          ) : (
            <p className="text-sm text-muted-foreground">Checking…</p>
          )}
        </section>

        <footer className="flex items-center justify-end gap-3 border-t pt-4">
          {error && <p className="mr-auto text-sm text-destructive">{error}</p>}
          <Button
            variant="ghost"
            onClick={() => setFolder(settings.workspacePath)}
            disabled={!dirty || saving}
          >
            Reset
          </Button>
          <Button onClick={save} disabled={!dirty || !folder || saving}>
            Save
          </Button>
        </footer>
      </div>
    </main>
  )
}
