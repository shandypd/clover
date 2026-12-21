import { flushSync } from 'react-dom'

/** The longest the screen waits for a page's data before it moves on anyway. */
const MAX_WAIT_MS = 250

export const isLoaded = () => !document.querySelector('.loading')

/** Resolves once no page shows "Loading…", so the animation shows the page itself. */
function loaded(): Promise<void> {
  const start = performance.now()
  return new Promise((resolve) => {
    const check = () => {
      if (isLoaded() || performance.now() - start > MAX_WAIT_MS) resolve()
      // A timer, not requestAnimationFrame: frames are paused while the transition gets ready.
      else setTimeout(check, 16)
    }
    check()
  })
}

/** The longest to wait for something to show. Later than this, moving the page would surprise. */
const MAX_LOOK_MS = 2_000

/** Runs once `find` has something, and never when it takes too long. Returns what stops the wait. */
export function whenFound<T>(find: () => T | false | null, run: (found: T) => void): () => void {
  const start = performance.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  const check = () => {
    const found = find()
    if (found) run(found)
    else if (performance.now() - start < MAX_LOOK_MS) timer = setTimeout(check, 16)
  }
  check()
  return () => clearTimeout(timer)
}

/**
 * Changes what is on screen with a fade, where the browser supports it. The styles are in
 * styles/motion.css, and they are off when the phone asks for less motion.
 */
export function animate(update: () => void) {
  if (!document.startViewTransition) {
    update()
    return
  }
  const transition = document.startViewTransition({
    update: () => {
      flushSync(update)
      return loaded()
    },
    types: ['page'],
  })
  // Rejects when the next one starts first, or the keyboard opens. Only the movement is skipped.
  transition.ready.catch(() => undefined)
}
