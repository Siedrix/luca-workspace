import { useEffect, useState } from 'react'
import { TopBar, type Section } from '@/components/top-bar'
import { WindowDragStrip } from '@/components/window-drag-strip'
import { Onboarding } from '@/pages/onboarding'
import { Docs } from '@/pages/docs'
import { Linear } from '@/pages/linear'
import { Repos } from '@/pages/repos'
import { Sessions, type CodingHandoff } from '@/pages/sessions'
import { Settings } from '@/pages/settings'
import type { AppSettings } from '../../shared/types'

type View = Section | 'settings'

const SECTION_KEY = 'section'

function initialSection(): Section {
  try {
    const saved = localStorage.getItem(SECTION_KEY)
    return saved === 'research' || saved === 'repos' || saved === 'docs' || saved === 'linear'
      ? saved
      : 'sessions'
  } catch {
    return 'sessions'
  }
}

function App(): React.JSX.Element | null {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [section, setSection] = useState<Section>(initialSection)
  const [view, setView] = useState<View>(section)
  // A research report handed to a new coding session, until the coding page uses it.
  const [handoff, setHandoff] = useState<CodingHandoff | null>(null)

  useEffect(() => {
    window.api.getSettings().then(setSettings)
  }, [])

  // Avoid flashing onboarding before settings have loaded.
  if (!settings) return null

  if (!settings.workspacePath) {
    return (
      <>
        <WindowDragStrip />
        <Onboarding onComplete={setSettings} />
      </>
    )
  }

  if (view === 'settings') {
    return (
      <Settings
        settings={settings}
        onSaved={(next) => {
          setSettings(next)
          setView(section)
        }}
        onClose={() => setView(section)}
      />
    )
  }

  const changeSection = (next: Section): void => {
    setSection(next)
    setView(next)
    try {
      localStorage.setItem(SECTION_KEY, next)
    } catch {
      // Remembering the section is a convenience; ignore storage failures.
    }
  }

  return (
    <main className="flex h-screen flex-col">
      <TopBar
        section={section}
        onSectionChange={changeSection}
        workspacePath={settings.workspacePath}
        onOpenSettings={() => setView('settings')}
      />
      {/* Keyed on the folder so switching work folders starts each section fresh. */}
      {section === 'research' ? (
        <Sessions
          key={`${settings.workspacePath}:research`}
          kind="research"
          workspacePath={settings.workspacePath}
          onStartCoding={(next) => {
            setHandoff(next)
            changeSection('sessions')
          }}
        />
      ) : section === 'sessions' ? (
        <Sessions
          key={`${settings.workspacePath}:code`}
          kind="code"
          workspacePath={settings.workspacePath}
          handoff={handoff}
          onHandoffUsed={() => setHandoff(null)}
        />
      ) : section === 'linear' ? (
        <Linear />
      ) : section === 'docs' ? (
        <Docs key={settings.workspacePath} />
      ) : (
        <Repos key={settings.workspacePath} workspacePath={settings.workspacePath} />
      )}
    </main>
  )
}

export default App
