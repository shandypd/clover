import { DatabaseBackup, Repeat, type LucideIcon } from 'lucide-react'
import { Suspense, useEffect, useState } from 'react'
import { db } from './data/db.ts'
import { isoDay } from './domain/period.ts'
import { DevSection } from './dev/devApp.ts'
import { BackupView } from './ui/BackupView.tsx'
import { BillsView } from './ui/BillsView.tsx'
import { ErrorBoundary, OpenFailed } from './ui/ErrorBoundary.tsx'
import { useBackupDue } from './ui/useBackupDue.ts'
import { usePlace, type View } from './ui/usePlace.ts'

const TABS: readonly { view: View; label: string; icon: LucideIcon }[] = [
  { view: 'bills', label: 'Bills', icon: Repeat },
  { view: 'backup', label: 'Backup', icon: DatabaseBackup },
]

/**
 * Whether the browser refused to open the data. The pages' own queries never say so: they wait for
 * it to open, and would show "Loading…" for ever.
 */
function useOpenFailed(): boolean {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    db.open().catch((error: unknown) => {
      console.error('The data could not be opened', error)
      setFailed(true)
    })
  }, [])
  return failed
}

export function App() {
  const openFailed = useOpenFailed()
  const { place, go } = usePlace()
  const tab = place.view
  const [today, setToday] = useState(() => isoDay(new Date()))
  // The phone keeps the app open for days, so check the day again whenever it comes back, and each
  // minute while it stays on the screen past midnight.
  useEffect(() => {
    const refresh = () => {
      const now = isoDay(new Date())
      if (document.visibilityState !== 'visible' || now === today) return
      setToday(now)
    }
    document.addEventListener('visibilitychange', refresh)
    const timer = setInterval(refresh, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      clearInterval(timer)
    }
  }, [today])
  const due = useBackupDue(today)

  return (
    <>
      <main>
        {openFailed ? (
          <OpenFailed />
        ) : (
          <ErrorBoundary key={tab}>
            {tab === 'bills' && <BillsView today={today} />}
            {tab === 'backup' && <BackupView today={today} />}
          </ErrorBoundary>
        )}
        {/* Outside the boundary, as it is there to replace stored data that breaks a page. */}
        {DevSection && (openFailed || tab === 'backup') && (
          <Suspense>
            <DevSection today={today} />
          </Suspense>
        )}
      </main>
      <nav aria-label="Pages">
        {TABS.map(({ view, label, icon: Icon }) => (
          <button
            key={view}
            type="button"
            className="tab"
            aria-current={view === tab ? 'page' : undefined}
            onClick={() => go(view)}
          >
            <span className="tab-icon">
              <Icon size={22} strokeWidth={view === tab ? 2.4 : 2} aria-hidden="true" />
              {view === 'backup' && due && <span className="dot" role="img" aria-label="Due" />}
            </span>
            {label}
          </button>
        ))}
      </nav>
    </>
  )
}
