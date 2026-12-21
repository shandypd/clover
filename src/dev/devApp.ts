import { lazy } from 'react'
import type { AppKind } from '../data/backup.ts'

/**
 * What differs in a dev app, which is online for each feature branch beside the real one. The build
 * fills in the mode, so everything else in this folder is left out of the real app.
 */

export const APP_KIND: AppKind = import.meta.env.MODE === 'dev' ? 'dev' : 'real'

/** Tools for testing, at the end of the Backup page. Null in the real app. */
export const DevSection =
  import.meta.env.MODE === 'dev'
    ? lazy(async () => ({ default: (await import('./DevSection.tsx')).DevSection }))
    : null
