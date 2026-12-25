import { Suspense, useEffect, useState } from 'react'
import { db } from './data/db.ts'
import { isoDay } from './domain/period.ts'
import { DevSection } from './dev/devApp.ts'
import type { Shown } from './ui/AmountsMenu.tsx'
import { BillsView } from './ui/BillsView.tsx'
import { ErrorBoundary, OpenFailed } from './ui/ErrorBoundary.tsx'
import { PageHead } from './ui/PageHead.tsx'
import { SettingsView } from './ui/SettingsView.tsx'
import { Toast } from './ui/Toast.tsx'
import { useBackupDue } from './ui/useBackupDue.ts'
import { usePlace } from './ui/usePlace.ts'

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
  const { view } = place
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
  // With the buffer, which changes nothing for bills that have none.
  const [shown, setShown] = useState<Shown>({ per: null, buffered: true })
  const due = useBackupDue(today)

  return (
    <main>
      {openFailed ? (
        <OpenFailed />
      ) : (
        <>
          {/* Outside the boundary, so that a backup can still be made when Bills cannot be shown. */}
          <PageHead view={view} backupDue={due !== null} onGo={go} />
          <ErrorBoundary key={view}>
            {view === 'bills' && <BillsView today={today} shown={shown} onShown={setShown} />}
            {view === 'settings' && <SettingsView today={today} />}
          </ErrorBoundary>
        </>
      )}
      {/* Outside the boundary, as it is there to replace stored data that breaks a page. */}
      {DevSection && (openFailed || view === 'settings') && (
        <Suspense>
          <DevSection today={today} />
        </Suspense>
      )}
      <Toast />
    </main>
  )
}
