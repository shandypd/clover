/**
 * Lets a row be swiped to the left with a finger. It follows the finger through `--pulled`, and on
 * release runs `done` when the swipe was clear or quick, otherwise it slides back. The row needs
 * `touch-action: pan-y`, so that the browser still scrolls the page, and then cancels the swipe.
 */

/** How far the finger goes before it is known which way it is heading. */
const DECIDE_PX = 8
/** A slanted scroll is no swipe: it has to go this many times further across than down. */
const FLATNESS = 1.5
/** From here on, letting go runs it. The row says so by its colour. */
const CLEAR_PX = 88
/** Past that, the row follows only this much of the finger. */
const RESISTANCE = 0.25
/** A flick this fast (pixels per millisecond) runs even a short swipe. */
const FLICK_SPEED = 0.6
const FLICK_MIN_PX = 40

type Gesture =
  | { state: 'ignored' }
  | { state: 'undecided'; x: number; y: number }
  | { state: 'swiping'; from: number; samples: { time: number; x: number }[] }

/** Starts listening on a row. Returns what stops the listening. */
export function swipeLeft(row: HTMLElement, done: () => void): () => void {
  let gesture: Gesture = { state: 'ignored' }

  // The row's own transition does the sliding back, and is off when the phone asks for less motion.
  const stop = () => {
    gesture = { state: 'ignored' }
    row.classList.remove('swiping', 'far-enough')
    row.style.removeProperty('--pulled')
  }

  const onStart = (event: TouchEvent) => {
    const touch = event.touches[0]
    stop()
    if (!touch || event.touches.length > 1) return
    gesture = { state: 'undecided', x: touch.clientX, y: touch.clientY }
  }

  const onMove = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (!touch || gesture.state === 'ignored') return
    if (event.touches.length > 1) return stop()
    if (gesture.state === 'undecided') {
      const [left, down] = [gesture.x - touch.clientX, Math.abs(touch.clientY - gesture.y)]
      if (Math.max(Math.abs(left), down) < DECIDE_PX) return
      if (left < down * FLATNESS) return stop()
      gesture = { state: 'swiping', from: gesture.x, samples: [] }
      row.classList.add('swiping')
    }
    if (event.cancelable) event.preventDefault()
    gesture.samples.push({ time: event.timeStamp, x: touch.clientX })
    const distance = Math.max(0, gesture.from - touch.clientX)
    const pulled = Math.min(distance, CLEAR_PX) + Math.max(0, distance - CLEAR_PX) * RESISTANCE
    row.style.setProperty('--pulled', `${pulled}px`)
    row.classList.toggle('far-enough', distance >= CLEAR_PX)
  }

  const onEnd = (event: TouchEvent) => {
    if (gesture.state !== 'swiping') return stop()
    const { from, samples } = gesture
    stop()
    // What was pressed under the finger is not meant to be tapped.
    if (event.cancelable) event.preventDefault()
    const last = samples.at(-1)
    if (!last) return
    const distance = from - last.x
    const before = samples.find((sample) => last.time - sample.time <= 100) ?? last
    const speed = last.time > before.time ? (before.x - last.x) / (last.time - before.time) : 0
    if (distance >= CLEAR_PX || (speed >= FLICK_SPEED && distance >= FLICK_MIN_PX)) done()
  }

  // Not passive, so that a swipe can stop the page from moving with it.
  const options = { passive: false }
  row.addEventListener('touchstart', onStart, { passive: true })
  row.addEventListener('touchmove', onMove, options)
  row.addEventListener('touchend', onEnd, options)
  row.addEventListener('touchcancel', stop)
  return () => {
    row.removeEventListener('touchstart', onStart)
    row.removeEventListener('touchmove', onMove)
    row.removeEventListener('touchend', onEnd)
    row.removeEventListener('touchcancel', stop)
  }
}
