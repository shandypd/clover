import { Check } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { dismissNotice, useNotice, type Notice } from './notify.ts'

const SHOWN_MS = 4_000
/** A long one, such as after an import, stays for as long as it takes to read. */
const PER_LETTER_MS = 60

const timeFor = ({ title, detail = '' }: Notice) =>
  Math.max(SHOWN_MS, (title.length + detail.length) * PER_LETTER_MS)

/** What was just done, at the top of the screen for a moment. A tap on it takes it away. */
export function Toast() {
  const notice = useNotice()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = box.current
    if (!notice || !element) return
    // Shown again for each one, which puts it above a sheet opened since.
    element.showPopover()
    const timer = setTimeout(dismissNotice, timeFor(notice))
    // An open sheet takes every tap, also those on what lies above it, so look at where it was.
    const onClick = (event: MouseEvent) => {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      const { clientX: x, clientY: y } = event
      if (x < left || x > right || y < top || y > bottom) return
      event.preventDefault()
      event.stopPropagation()
      dismissNotice()
    }
    document.addEventListener('click', onClick, { capture: true })
    return () => {
      clearTimeout(timer)
      document.removeEventListener('click', onClick, { capture: true })
      if (element.isConnected) element.hidePopover()
    }
  }, [notice])
  return (
    <div role="status">
      {notice && (
        <div ref={box} popover="manual" className="toast">
          <Check size={20} aria-hidden="true" />
          <span>
            <span className="toast-title">{notice.title}</span>
            {notice.detail && <small>{notice.detail}</small>}
          </span>
        </div>
      )}
    </div>
  )
}
