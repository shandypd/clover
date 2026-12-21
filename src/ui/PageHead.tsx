import { Moon, Sun } from 'lucide-react'
import { animate } from './motion.ts'
import { useTheme } from './theme.ts'

/** Switches between light and dark. The same corner of every page. */
function ThemeButton() {
  const [theme, choose] = useTheme()
  const dark = theme === 'dark'
  const Icon = dark ? Sun : Moon
  return (
    <button
      type="button"
      className="icon-button theme-button"
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={() => animate(() => choose(dark ? 'light' : 'dark'))}
    >
      <Icon size={20} aria-hidden="true" />
    </button>
  )
}

/** The head of a page. */
export function PageTitle({ title }: { title: string }) {
  return (
    <div className="page-head">
      <div className="title-row">
        <h1>{title}</h1>
        <ThemeButton />
      </div>
    </div>
  )
}
