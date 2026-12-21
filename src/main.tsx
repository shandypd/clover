import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

// The data lives only in this browser, so ask it not to clear the data when space runs low.
void navigator.storage?.persist?.()

// Keeps the app on the phone, so that it opens offline. Only for the built app: in development the
// files change all the time.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('/sw.js')
    .then((registration) => {
      // The browser looks for a new version only when a page loads, and the phone can keep this one
      // open for days. Offline, it finds out the next time.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update().catch(() => undefined)
      })
    })
    .catch((error: unknown) => {
      console.error('Offline support is not available', error)
    })
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
