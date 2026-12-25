import { Trash2 } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, type MouseEvent, type ReactNode } from 'react'
import { dragToClose } from './dragToClose.ts'
import { LeavingContext } from './leaving.ts'
import { dismissNotice } from './notify.ts'

/** Long enough for the second of two quick taps, and too short to notice. */
const STRAY_TAP_MS = 350

/** A second tap on Save would otherwise land on what is there by then, such as another bill. */
function ignoreTaps() {
  const stop = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  document.addEventListener('click', stop, { capture: true })
  setTimeout(() => document.removeEventListener('click', stop, { capture: true }), STRAY_TAP_MS)
}

/**
 * A modal dialog that is open while it is shown. Going back closes it through onClose, and asks
 * first when something was typed.
 */
export function Modal(props: {
  labelledBy: string
  /** When Save opens it, where the second of two quick taps would choose something unread. */
  opensOnSave?: boolean
  /** What to ask before closing, also when nothing was typed, when that would lose something. */
  unsaved?: string | undefined
  /** Takes all of the height, so that it holds still while what it shows changes. */
  tall?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const { opensOnSave } = props
  const dialog = useRef<HTMLDialogElement>(null)
  const typed = useRef(false)
  const pulledDown = useEffectEvent((element: HTMLElement) => askToClose(element, props.onClose))
  useEffect(() => {
    const element = dialog.current
    // It would lie half over what was said before.
    dismissNotice()
    element?.showModal()
    // Opening moves the focus to the first button, so it goes to the field to start with after.
    const start = element?.querySelector<HTMLElement>('[data-start]')
    if (start) start.focus()
    // Else a field first in the sheet would take it, and open the keyboard before it is asked for.
    else if (element && typingIn(element)) {
      element.tabIndex = -1
      element.focus()
    }
    const stopDragging = element && dragToClose(element, () => pulledDown(element))
    return () => {
      stopDragging?.()
      element?.close()
      ignoreTaps()
    }
  }, [])
  useEffect(() => {
    if (opensOnSave) ignoreTaps()
  }, [opensOnSave])
  const mayClose = () => {
    const question = props.unsaved ?? (typed.current ? 'Discard what you entered?' : null)
    return question === null || window.confirm(question)
  }
  const mayLeave = () => {
    if (typed.current && !window.confirm('Leave without saving your changes?')) return false
    typed.current = false
    return true
  }
  return (
    <dialog
      ref={dialog}
      className={props.tall ? 'tall' : undefined}
      aria-labelledby={props.labelledBy}
      onMouseDown={keepCursor}
      onClickCapture={chooseWithoutFocus}
      onChange={(event) => {
        // A search is not worth keeping.
        if (!(event.target as Element).matches('[type=search]')) typed.current = true
      }}
      onClick={(event) => {
        // Today and Yesterday fill in a field too, without the event of one.
        if ((event.target as Element).closest('.day-field button')) typed.current = true
      }}
      onCancel={(event) => {
        // React passes this on from a sheet opened on top, which closes alone.
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        if (mayClose()) props.onClose()
      }}
      onClose={(event) => {
        // The browser may close it without asking. The page must then know.
        if (event.currentTarget.isConnected && !event.currentTarget.open) props.onClose()
      }}
    >
      <LeavingContext value={mayLeave}>{props.children}</LeavingContext>
    </dialog>
  )
}

const TEXT_FIELD = 'input:not([type=radio], [type=checkbox], [type=date]), textarea'

/** The field with the cursor, when it is in this dialog and is one to type in. */
function typingIn(dialog: HTMLElement): HTMLElement | null {
  const active = document.activeElement
  return active instanceof HTMLElement && active.matches(TEXT_FIELD) && dialog.contains(active)
    ? active
    : null
}

/**
 * A tap on a button or a choice would take the cursor from the field it is in, which shuts the
 * keyboard, and the next tap on a field opens it again. A tap that only chooses leaves it be. Keys
 * and screen readers do not press the mouse, so they still move the focus as they should.
 */
function keepCursor(event: MouseEvent<HTMLDialogElement>) {
  if (typingIn(event.currentTarget) && (event.target as Element).closest('button, label.choice')) {
    event.preventDefault()
  }
}

/** The click on a choice's label would move the cursor to its radio button, so it is made there. */
function chooseWithoutFocus(event: MouseEvent<HTMLDialogElement>) {
  const target = event.target as Element
  const choice = target.closest('label.choice')
  if (!choice || target.matches('input') || !typingIn(event.currentTarget)) return
  event.preventDefault()
  choice.querySelector('input')?.click()
}

/** Closes a dialog the way going back does, asking first when something was typed. */
function askToClose(inside: HTMLElement, onClose: () => void) {
  const dialog = inside.closest('dialog')
  // Older browsers cannot ask.
  if (dialog && 'requestClose' in dialog) dialog.requestClose()
  else onClose()
}

/** Delete, Cancel and Save at the foot of a dialog. One with a cross at its head has no Cancel. */
export function DialogActions(props: {
  busy: boolean
  onDelete: (() => void) | null
  /** What the button that deletes says. */
  deleteLabel?: string
  onClose?: () => void
  /** Nothing was filled in, so there is only Done. */
  nothingToSave?: boolean
  canSave?: boolean
}) {
  const { onClose } = props
  return (
    <div className={onClose ? 'actions' : 'actions wide'}>
      {props.onDelete && (
        <button type="button" className="danger" disabled={props.busy} onClick={props.onDelete}>
          <Trash2 size={18} aria-hidden="true" />
          {props.deleteLabel ?? 'Delete'}
        </button>
      )}
      {onClose && (
        <button type="button" onClick={(event) => askToClose(event.currentTarget, onClose)}>
          {props.nothingToSave ? 'Done' : 'Cancel'}
        </button>
      )}
      {props.canSave !== false && !props.nothingToSave && (
        <button type="submit" className="primary" disabled={props.busy}>
          Save
        </button>
      )}
    </div>
  )
}
