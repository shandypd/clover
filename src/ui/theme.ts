import { useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'

/** Also read by public/theme.js, which sets the theme before the first paint. */
const KEY = 'clover:theme'

const phoneIsDark = window.matchMedia('(prefers-color-scheme: dark)')

/** The theme chosen here, or the phone's own when none was. */
function currentTheme(): Theme {
  const chosen = document.documentElement.dataset['theme']
  if (chosen === 'light' || chosen === 'dark') return chosen
  return phoneIsDark.matches ? 'dark' : 'light'
}

/** The phone's own bar above the page takes the page's colour. */
function colourBar() {
  const { backgroundColor } = getComputedStyle(document.documentElement)
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = backgroundColor
  }
}

/** The theme shown, and a way to choose one. It is kept on this phone only, not in backups. */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState(currentTheme)
  useEffect(() => {
    const follow = () => setTheme(currentTheme())
    phoneIsDark.addEventListener('change', follow)
    return () => phoneIsDark.removeEventListener('change', follow)
  }, [])
  useEffect(colourBar, [theme])
  const choose = (next: Theme) => {
    document.documentElement.dataset['theme'] = next
    localStorage.setItem(KEY, next)
    setTheme(next)
  }
  return [theme, choose]
}
