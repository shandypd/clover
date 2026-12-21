export type UpdateResult = 'reloading' | 'newest' | 'no-connection'

/** Waits until a new version is stored and has taken over. False when it could not be fetched. */
const takesOver = (worker: ServiceWorker) =>
  new Promise<boolean>((resolve) => {
    const check = () => {
      if (worker.state === 'activated') resolve(true)
      if (worker.state === 'redundant') resolve(false)
    }
    worker.addEventListener('statechange', check)
    check()
  })

/**
 * Whether this page is from before the version on the phone. The browser also fetches a new one by
 * itself when the app opens, and the page then still shows the old one.
 */
async function isPageOld(): Promise<boolean> {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"]')
  const newest = await (await fetch('/')).text()
  return script !== null && !newest.includes(new URL(script.src).pathname)
}

/** Fetches the newest version, if there is one, and shows it. */
export async function updateNow(): Promise<UpdateResult> {
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration) throw new Error('This app is not stored on the phone yet. Reload it first.')
  let connected = await registration.update().then(
    () => true,
    () => false,
  )
  const coming = registration.installing ?? registration.waiting
  if (coming && !(await takesOver(coming))) connected = false
  if (await isPageOld()) {
    window.location.reload()
    return 'reloading'
  }
  return connected ? 'newest' : 'no-connection'
}
