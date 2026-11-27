import type { Id, Warning } from '@aplat/engine'
import { useShallow } from 'zustand/shallow'
import { useSync } from '../sync/page.ts'

const NONE: Warning[] = []

/**
 * What one box draws: its item, whether it is rejected, whether it is new since the last Done, who created it, its
 * warnings, and how many notes and dangers are attached to it, which it counts when they fold away at a distance.
 */
export function useBox(id: Id) {
  return useSync(
    useShallow((state) => ({
      item: state.display.items[id],
      rejected: state.rejected.has(id),
      fresh: state.fresh.has(id),
      createdBy: state.createdBy.get(id),
      warnings: state.warnings.get(id) ?? NONE,
      notes: Object.values(state.display.items).filter((one) => one.kind === 'note' && one.on === id).length,
      dangers: Object.values(state.display.items).filter((one) => one.kind === 'danger' && one.on === id).length,
    })),
  )
}
