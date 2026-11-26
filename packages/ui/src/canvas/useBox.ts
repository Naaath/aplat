import type { Id } from '@aplat/engine'
import { useShallow } from 'zustand/shallow'
import { useSync } from '../sync/page.ts'
import { isRejected } from './boxes.ts'

/** What one box draws: its item, whether it is rejected, whether an agent changed it since the last Done. */
export function useBox(id: Id) {
  return useSync(
    useShallow((state) => {
      const item = state.display.items[id]
      return {
        item,
        rejected: item ? isRejected(id, item, state.live, state.display) : false,
        fresh: state.fresh.has(id),
      }
    }),
  )
}
