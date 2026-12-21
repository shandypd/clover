import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { animate, isLoaded, whenFound } from './motion.ts'

/** Where in the app the user is: Bills, or Backup. */
const placeSchema = z.object({
  view: z.enum(['bills', 'backup']),
  /** How far down the page was when it was left, to return to. */
  scroll: z.number(),
})

type Place = z.infer<typeof placeSchema>
export type View = Place['view']

const home = (): Place => ({ view: 'bills', scroll: 0 })

/** The browser keeps this with its history, so it is still there after a reload. */
const placeNow = (): Place => placeSchema.safeParse(history.state).data ?? home()

/**
 * Moves between pages with the browser's own history, so that Android's back works. Bills is always
 * the first entry and Backup comes after it, so back goes from Backup to Bills, and then leaves.
 */
export function usePlace() {
  const [place, setPlace] = useState(placeNow)
  /** Set while the browser goes back, which takes a moment. */
  const leaving = useRef(false)

  const draw = (next: Place) => animate(() => setPlace(next))

  useEffect(() => {
    // The page is drawn after the browser would have scrolled, so it is done below instead.
    history.scrollRestoration = 'manual'
    const returned = () => {
      leaving.current = false
      draw(placeNow())
    }
    window.addEventListener('popstate', returned)
    return () => window.removeEventListener('popstate', returned)
  }, [])

  // A page that comes back first has to read its data, and is too short to scroll until then.
  useLayoutEffect(() => whenFound(isLoaded, () => void window.scrollTo(0, place.scroll)), [place])

  // Each move reads the browser's history and not what is drawn, which may be one tap behind.
  const go = (view: View) => {
    const now = placeNow()
    if (leaving.current || view === now.view) return
    if (view === 'bills') {
      leaving.current = true
      history.back()
      return
    }
    const next: Place = { view, scroll: 0 }
    history.replaceState({ ...now, scroll: window.scrollY }, '')
    history.pushState(next, '')
    draw(next)
  }

  return { place, go }
}
