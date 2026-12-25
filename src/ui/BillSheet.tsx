import { useState } from 'react'
import { bufferOf, defaultBuffer } from '../domain/buffer.ts'
import type { Books, Due } from '../domain/dues.ts'
import type { Payment, Settings } from '../domain/records.ts'
import { Switch } from './fields.tsx'
import { useMayLeave } from './leaving.ts'
import { Modal } from './Modal.tsx'
import { PaidList } from './PaidList.tsx'
import { PayForm } from './PayForm.tsx'
import { RecurringForm } from './RecurringForm.tsx'
import { TopUpForm } from './TopUpForm.tsx'

export type BillTab = 'pay' | 'edit'

/** Everything to do with one bill: paying it, and editing it. */
export function BillSheet(props: {
  /** It and what is unpaid of it, as they were when the sheet opened. */
  books: Books
  /** None once it has ended, which leaves only editing. */
  dues: readonly Due[]
  /** Another one after each payment opened from here, so that the forms start again from what is left. */
  round: number
  /** The one to start on. */
  tab: BillTab
  settings: readonly Settings[]
  today: string
  /** Called with the id of a new payment. */
  onPaid: (id: string) => void
  /** Opens a payment of it, to correct or delete. */
  onPayment: (payment: Payment) => void
  /** Opens what is left of what was missed, to correct it. */
  onLeft: () => void
  /** Called with the id of the bill once an edit is saved. */
  onSaved: (id: string) => void
  /** Called once the bill is deleted. */
  onDeleted: () => void
  onClose: () => void
}) {
  const { books, dues, settings, today, onClose } = props
  const { bill } = books
  const canPay = dues.length > 0
  const isMissed = dues.some(({ overdue }) => overdue)
  const [tab, setTab] = useState(props.tab)
  // Kept here, as the forms start again after each payment opened from the list.
  const [allPaid, setAllPaid] = useState(false)
  const history = (
    <PaidList
      books={books}
      today={today}
      all={allPaid}
      onAll={() => setAllPaid(true)}
      onPayment={(payment) => {
        // One that ended shows them in Edit, until a correction leaves something to pay.
        setTab('pay')
        props.onPayment(payment)
      }}
    />
  )
  return (
    <Modal labelledBy="bill-title" tall onClose={onClose}>
      <h2 id="bill-title">{bill.name}</h2>
      {canPay && <Tabs tab={tab} onTab={setTab} />}
      {isMissed && tab === 'pay' ? (
        <TopUpForm
          key={props.round}
          titleId="bill-title"
          books={books}
          today={today}
          again={props.round > 0}
          onLeft={props.onLeft}
          history={history}
          onSaved={props.onPaid}
          onClose={onClose}
        />
      ) : canPay && tab === 'pay' ? (
        <PayForm
          key={props.round}
          titleId="bill-title"
          books={books}
          buffer={bufferOf(bill, settings)}
          today={today}
          again={props.round > 0}
          history={history}
          onSaved={props.onPaid}
          onClose={onClose}
        />
      ) : (
        <RecurringForm
          key={props.round}
          titleId="bill-title"
          books={books}
          dues={dues}
          defaultBuffer={defaultBuffer(settings)}
          today={today}
          history={!canPay && history}
          onSaved={props.onSaved}
          onDeleted={props.onDeleted}
          onClose={onClose}
        />
      )}
    </Modal>
  )
}

/** Save is for the tab in sight, so what was typed in the other one is not kept without a word. */
function Tabs({ tab, onTab }: { tab: BillTab; onTab: (tab: BillTab) => void }) {
  const mayLeave = useMayLeave()
  return (
    <Switch
      label="Pay or edit"
      options={[
        { value: 'pay', label: 'Pay' },
        { value: 'edit', label: 'Edit' },
      ]}
      value={tab}
      onChange={(next) => {
        if (next !== tab && mayLeave()) onTab(next)
      }}
    />
  )
}
