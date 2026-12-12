import { useEffect, useMemo, useState } from 'react'
import { TopBar, type Section } from '@/components/top-bar'
import { WindowDragStrip } from '@/components/window-drag-strip'
import { useAttention } from '@/hooks/use-attention'
import { Onboarding } from '@/pages/onboarding'
import { Docs } from '@/pages/docs'
import { Linear } from '@/pages/linear'
import { Repos } from '@/pages/repos'
import { Sessions, type CodingHandoff } from '@/pages/sessions'
import { Settings } from '@/pages/settings'
import { Team } from '@/pages/team'
import type { AgentKind, AppSettings } from '../../shared/types'

type View = Section | 'settings'

const SECTION_KEY = 'section'

/** The section that shows a session of this kind. Planning and building both live in Sessions. */
function sectionFor(kind: AgentKind): Section {
  switch (kind) {
    case 'research':
      return 'research'
    case 'planning':
    case 'building':
      return 'sessions'
  }
}

function rememberSection(section: Section): void {
  try {
    localStorage.setItem(SECTION_KEY, section)
  } catch {
    // Remembering the section is a convenience; ignore storage failures.
  }
}

function initialSection(): Section {
  try {
    const saved = localStorage.getItem(SECTION_KEY)
    return saved === 'research' ||
      saved === 'repos' ||
      saved === 'docs' ||
      saved === 'linear' ||
      saved === 'team'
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

  // A session to open, e.g. from a clicked notification. A fresh nonce each time, so opening the
  // same session again still counts.
  const [focusSession, setFocusSession] = useState<{ id: string; nonce: number } | null>(null)
  const attention = useAttention()
  const counts = useMemo(() => {
    const next: Partial<Record<Section, number>> = {}
    for (const flag of attention.values()) {
      const section = sectionFor(flag.kind)
      next[section] = (next[section] ?? 0) + 1
    }
    return next
  }, [attention])

  useEffect(() => {
    window.api.getSettings().then(setSettings)
  }, [])

  // A notification was clicked: leave Settings if open, go to the session's section and open it.
  // Writing the selection to localStorage isn't enough when that section is already showing.
  useEffect(
    () =>
      window.api.onAttentionOpen(({ sessionId, kind }) => {
        const next = sectionFor(kind)
        setSection(next)
        setView(next)
        rememberSection(next)
        setFocusSession({ id: sessionId, nonce: Date.now() })
      }),
    []
  )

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

  // Moving around by hand drops a notification's pick (it is already remembered), so coming back
  // to Sessions doesn't reopen it over a later choice.
  const changeSection = (next: Section): void => {
    setSection(next)
    setView(next)
    rememberSection(next)
    setFocusSession(null)
  }

  return (
    <main className="flex h-screen flex-col">
      <TopBar
        section={section}
        onSectionChange={changeSection}
        workspacePath={settings.workspacePath}
        onOpenSettings={() => {
          setView('settings')
          setFocusSession(null)
        }}
        counts={counts}
      />
      {/* Keyed on the folder so switching work folders starts each section fresh. */}
      {section === 'research' ? (
        <Sessions
          key={`${settings.workspacePath}:research`}
          kind="research"
          workspacePath={settings.workspacePath}
          focusSessionId={focusSession}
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
          focusSessionId={focusSession}
          handoff={handoff}
          onHandoffUsed={() => setHandoff(null)}
        />
      ) : section === 'linear' ? (
        <Linear />
      ) : section === 'team' ? (
        <Team key={settings.workspacePath} />
      ) : section === 'docs' ? (
        <Docs key={settings.workspacePath} />
      ) : (
        <Repos key={settings.workspacePath} workspacePath={settings.workspacePath} />
      )}
    </main>
  )
}

export default App
