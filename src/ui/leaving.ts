import { createContext, useContext } from 'react'

/** Given by the open sheet. See useMayLeave. */
export const LeavingContext = createContext<() => boolean>(() => true)

/**
 * For moving on from what a sheet shows, such as to its other tab. Asks first when something was
 * typed, and returns whether to go on. What was typed then counts as dropped.
 */
export const useMayLeave = () => useContext(LeavingContext)
