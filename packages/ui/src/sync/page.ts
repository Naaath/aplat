// The page's sync, and the hooks the features read it with.
import { useStore } from 'zustand'
import { http, pageToken } from './server.ts'
import { createSync, type SyncState } from './store.ts'

const sync = createSync(http(pageToken()))

export const { start, send, revert, caughtUp, dismiss } = sync

/** Reads the sync's state; a component re-renders only when what `select` returns changes. */
export function useSync<T>(select: (state: SyncState) => T): T {
  return useStore(sync.store, select)
}

/** The state as it is now, for event handlers. */
export const syncState = () => sync.store.getState()
