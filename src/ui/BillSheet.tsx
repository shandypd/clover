import { useState } from 'react'
import { defaultBuffer } from '../domain/buffer.ts'
import type { ToPay } from '../domain/missed.ts'
import type { Payment, RecordSet, Recurring } from '../domain/records.ts'
import type { Due } from '../domain/recurring.ts'
import { Switch } from './fields.tsx'
import { useMayLeave } from './leaving.ts'
import { Modal } from './Modal.tsx'
import { PayForm } from './PayForm.tsx'
import { RecurringForm } from './RecurringForm.tsx'
import { TopUpForm } from './TopUpForm.tsx'

export type BillTab = 'pay' | 'edit'

/** Everything to do with one bill: paying it, and editing it. */
export function BillSheet(props: {
  bill: Recurring
  /** What to pay of it. Null once it has ended, which leaves only editing. */
  paying: ToPay | null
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
  onClose: () => void
}) {
  const { bill, paying, records, today, onClose } = props
  const [tab, setTab] = useState(props.tab)
  return (
    <Modal labelledBy="bill-title" tall onClose={onClose}>
      <h2 id="bill-title">{bill.name}</h2>
      {paying && <Tabs tab={tab} onTab={setTab} />}
      {paying?.missed && tab === 'pay' ? (
        <TopUpForm
          titleId="bill-title"
          missed={paying.missed}
          today={today}
          onPaid={props.onPaid}
          onClose={onClose}
        />
      ) : paying && tab === 'pay' ? (
        <PayForm
          titleId="bill-title"
          paying={paying}
          records={records}
          today={today}
          onPaid={props.onPaid}
          onClose={onClose}
        />
      ) : (
        <RecurringForm
          titleId="bill-title"
          bill={bill}
          payments={records.payments}
          dues={props.dues}
          defaultBuffer={defaultBuffer(records.settings)}
          today={today}
          onPayment={props.onPayment}
          onSaved={props.onSaved}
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
