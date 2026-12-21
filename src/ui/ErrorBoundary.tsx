import { Component, type ReactNode } from 'react'

const ReloadButton = () => (
  <button type="button" onClick={() => window.location.reload()}>
    Reload
  </button>
)

/** Shown in place of every page when the browser cannot open the data. */
export const OpenFailed = () => (
  <div role="alert">
    <h1>Your data could not be opened</h1>
    <p>Reload, or restart your phone. Do not clear Chrome’s site data, as that deletes it.</p>
    <ReloadButton />
  </div>
)

/** Shows an explanation instead of a blank page when a screen fails. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert">
        <h1>This page could not be shown</h1>
        <p>What you saved before is still stored. Reload the page to try again.</p>
        <ReloadButton />
      </div>
    )
  }
}
