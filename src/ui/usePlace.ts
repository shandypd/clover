import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { animate } from './motion.ts'

/** Where in the app the user is: Bills, or Settings. */
const placeSchema = z.object({
  view: z.enum(['bills', 'settings']),
})

type Place = z.infer<typeof placeSchema>
export type View = Place['view']

const home = (): Place => ({ view: 'bills' })

/** The browser keeps this with its history, so it is still there after a reload. */
const placeNow = (): Place => placeSchema.safeParse(history.state).data ?? home()

/**
 * Moves between pages with the browser's own history, so that Android's back works. Bills is always
 * the first entry and Settings comes after it, so back goes from Settings to Bills, and then leaves.
 */
export function usePlace() {
  const [place, setPlace] = useState(placeNow)
  /** Set while the browser goes back, which takes a moment. */
  const leaving = useRef(false)

  const draw = (next: Place) => animate(() => setPlace(next))

  useEffect(() => {
    // The browser would scroll to where the page was before the new one is drawn.
    history.scrollRestoration = 'manual'
    const returned = () => {
      leaving.current = false
      draw(placeNow())
    }
    window.addEventListener('popstate', returned)
    return () => window.removeEventListener('popstate', returned)
  }, [])

  // Settings is only reached from the top of Bills, so each page opens at its top.
  // Not returned: newer browsers return a promise here, which React would take for a cleanup.
  useLayoutEffect(() => {
    void window.scrollTo(0, 0)
  }, [place])

  // Each move reads the browser's history and not what is drawn, which may be one tap behind.
  const go = (view: View) => {
    const now = placeNow()
    if (leaving.current || view === now.view) return
    if (view === 'bills') {
      leaving.current = true
      history.back()
      return
    }
    const next: Place = { view }
    history.pushState(next, '')
    draw(next)
  }

  return { place, go }
}
