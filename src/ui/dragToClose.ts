/**
 * Lets a sheet be pulled down with a finger, the way its handle suggests. It follows the finger, and
 * on release asks to close when the pull was clear or quick, otherwise it slides back. The browser's
 * own scrolling is left alone unless the finger first goes down while the content is at its top, or
 * starts on the head of the sheet.
 */

/** How far the finger goes before it is known which way it is heading. */
const DECIDE_PX = 6
/** A pull this far closes, or a third of a short sheet. */
const CLOSE_PX = 120
/** A flick this fast (pixels per millisecond) closes even a short pull. */
const FLICK_SPEED = 0.5
const FLICK_MIN_PX = 24
/** The top of the sheet, where its handle is, counts as its head. */
const HANDLE_PX = 32

type Gesture =
  | { state: 'ignored' }
  | { state: 'undecided'; x: number; y: number; head: boolean }
  | { state: 'pulling'; from: number; samples: { time: number; y: number }[] }

/** Whether something between the finger and the sheet has been scrolled down, so it scrolls instead. */
function scrolledDown(target: Element, sheet: HTMLElement): boolean {
  for (let at: Element | null = target; at && at !== sheet; at = at.parentElement) {
    if (at.scrollTop > 0) return true
  }
  return sheet.scrollTop > 0
}

/**
 * Starts listening on a sheet. `close` asks the way going back does, so that it can say no after
 * something was typed. Returns what stops the listening.
 */
export function dragToClose(sheet: HTMLDialogElement, close: () => void): () => void {
  let gesture: Gesture = { state: 'ignored' }

  const shift = (distance: number) => {
    sheet.style.transition = 'none'
    sheet.style.translate = `0 ${distance}px`
  }
  // The sheet's own transition does the sliding, and is off when the phone asks for less motion.
  const slideBack = () => {
    sheet.style.transition = ''
    sheet.style.translate = ''
  }

  const onStart = (event: TouchEvent) => {
    const touch = event.touches[0]
    const target = event.target
    // A sheet on top of this one has its own listener.
    if (!touch || !(target instanceof Element) || target.closest('dialog') !== sheet) {
      gesture = { state: 'ignored' }
      return
    }
    if (event.touches.length > 1) {
      if (gesture.state === 'pulling') slideBack()
      gesture = { state: 'ignored' }
      return
    }
    const head =
      target.closest('h2') !== null ||
      (target === sheet && touch.clientY - sheet.getBoundingClientRect().top < HANDLE_PX)
    gesture =
      head || !scrolledDown(target, sheet)
        ? { state: 'undecided', x: touch.clientX, y: touch.clientY, head }
        : { state: 'ignored' }
  }

  const onMove = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (!touch || gesture.state === 'ignored') return
    if (event.touches.length > 1) {
      if (gesture.state === 'pulling') slideBack()
      gesture = { state: 'ignored' }
      return
    }
    if (gesture.state === 'undecided') {
      const [across, down] = [touch.clientX - gesture.x, touch.clientY - gesture.y]
      if (Math.max(Math.abs(across), Math.abs(down)) < DECIDE_PX) return
      if (down <= 0 || Math.abs(across) > down) {
        gesture = { state: 'ignored' }
        return
      }
      gesture = { state: 'pulling', from: gesture.y, samples: [] }
    }
    if (event.cancelable) event.preventDefault()
    gesture.samples.push({ time: event.timeStamp, y: touch.clientY })
    shift(Math.max(0, touch.clientY - gesture.from))
  }

  const onEnd = (event: TouchEvent) => {
    if (gesture.state !== 'pulling') return
    const { from, samples } = gesture
    gesture = { state: 'ignored' }
    const last = samples[samples.length - 1]
    if (!last) return slideBack()
    // What was pressed under the finger is not meant to be tapped.
    if (event.cancelable) event.preventDefault()
    const distance = Math.max(0, last.y - from)
    const before = samples.find((sample) => last.time - sample.time <= 100) ?? last
    const speed = last.time > before.time ? (last.y - before.y) / (last.time - before.time) : 0
    const clear = distance >= Math.min(CLOSE_PX, sheet.offsetHeight / 3)
    if (!clear && !(speed >= FLICK_SPEED && distance >= FLICK_MIN_PX)) return slideBack()
    close()
    // Said no, or not yet closed: the sheet goes back with everything in it.
    if (sheet.isConnected && sheet.open) slideBack()
  }

  const onCancel = () => {
    if (gesture.state === 'pulling') slideBack()
    gesture = { state: 'ignored' }
  }

  // Not passive, so that a pull can stop the page from moving with it.
  const options = { passive: false }
  sheet.addEventListener('touchstart', onStart, { passive: true })
  sheet.addEventListener('touchmove', onMove, options)
  sheet.addEventListener('touchend', onEnd, options)
  sheet.addEventListener('touchcancel', onCancel)
  return () => {
    sheet.removeEventListener('touchstart', onStart)
    sheet.removeEventListener('touchmove', onMove)
    sheet.removeEventListener('touchend', onEnd)
    sheet.removeEventListener('touchcancel', onCancel)
  }
}
