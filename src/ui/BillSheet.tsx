import { useState } from 'react'
import { defaultBuffer } from '../domain/buffer.ts'
import type { ToPay } from '../domain/missed.ts'
import type { Payment, RecordSet, Recurring } from '../domain/records.ts'
import type { Due } from '../domain/recurring.ts'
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
  bill: Recurring
  /** What to pay of it. Null once it has ended, which leaves only editing. */
  paying: ToPay | null
  /** Another one after each payment opened from here, so that the forms start again from what is left. */
  round: number
  /** The one to start on. */
  tab: BillTab
  records: RecordSet
  dues: readonly Due[]
  today: string
  /** Called with the id of a new payment. */
  onPaid: (id: string) => void
  /** Opens a payment of it, to correct or delete. */
  onPayment: (payment: Payment) => void
  /** Called with the id of the bill once an edit is saved. */
  onSaved: (id: string) => void
  /** Called once the bill is deleted. */
  onDeleted: () => void
  onClose: () => void
}) {
  const { bill, paying, records, today, onClose } = props
  const [tab, setTab] = useState(props.tab)
  // Kept here, as the forms start again after each payment opened from the list.
  const [allPaid, setAllPaid] = useState(false)
  const history = (
    <PaidList
      bill={bill}
      payments={records.payments}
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
      {paying && <Tabs tab={tab} onTab={setTab} />}
      {paying?.missed && tab === 'pay' ? (
        <TopUpForm
          key={props.round}
          titleId="bill-title"
          missed={paying.missed}
          today={today}
          again={props.round > 0}
          history={history}
          onSaved={props.onPaid}
          onClose={onClose}
        />
      ) : paying && tab === 'pay' ? (
        <PayForm
          key={props.round}
          titleId="bill-title"
          paying={paying}
          records={records}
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
          bill={bill}
          payments={records.payments}
          dues={props.dues}
          defaultBuffer={defaultBuffer(records.settings)}
          today={today}
          history={!paying && history}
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
