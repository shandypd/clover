import { ArrowLeft, Moon, Settings, Sun } from 'lucide-react'
import { animate } from './motion.ts'
import { useTheme } from './theme.ts'
import type { View } from './usePlace.ts'

/** Switches between light and dark. At the top of every page. */
function ThemeButton() {
  const [theme, choose] = useTheme()
  const dark = theme === 'dark'
  const Icon = dark ? Sun : Moon
  return (
    <button
      type="button"
      className="icon-button quiet-button"
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={() => animate(() => choose(dark ? 'light' : 'dark'))}
    >
      <Icon size={20} aria-hidden="true" />
    </button>
  )
}

/** The head of a page. Bills leads to Settings, which leads back. */
export function PageHead(props: {
  view: View
  /** Marks the way to Settings, where backups are made. */
  backupDue: boolean
  onGo: (view: View) => void
}) {
  const { view, backupDue, onGo } = props
  return (
    <div className="page-head">
      {view === 'settings' && (
        <button
          type="button"
          className="icon-button back-button"
          aria-label="Back to Bills"
          onClick={() => onGo('bills')}
        >
          <ArrowLeft size={22} aria-hidden="true" />
        </button>
      )}
      <h1>{view === 'bills' ? 'Bills' : 'Settings'}</h1>
      <ThemeButton />
      {view === 'bills' && (
        <button
          type="button"
          className="icon-button quiet-button"
          aria-label={backupDue ? 'Settings, a backup is due' : 'Settings'}
          onClick={() => onGo('settings')}
        >
          <Settings size={20} aria-hidden="true" />
          {backupDue && <span className="dot" />}
        </button>
      )}
    </div>
  )
}
