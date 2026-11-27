import type { Id, Warning } from '@aplat/engine'
import { useShallow } from 'zustand/shallow'
import { useSync } from '../sync/page.ts'

const NONE: Warning[] = []

/** What one box draws: its item, whether it is rejected, whether it is new since the last Done, its warnings. */
export function useBox(id: Id) {
  return useSync(
    useShallow((state) => ({
      item: state.display.items[id],
      rejected: state.rejected.has(id),
      fresh: state.fresh.has(id),
      warnings: state.warnings.get(id) ?? NONE,
    })),
  )
}
