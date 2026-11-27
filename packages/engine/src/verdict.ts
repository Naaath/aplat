import { itemsOf, live, progress, rejected } from './graph.ts'
import type { Id, Item, Subject } from './model.ts'

export type Verdict = { decided: Id[]; world: Id[]; outcomes: Id[]; dangers: Id[] }

/**
 * Once every live fork the user decides is decided, and at least one is: the live forks the user decided, the live
 * world forks, the live outcomes, the dangers not rejected; null before. Each in the order of `items`.
 */
export function verdict(subject: Subject): Verdict | null {
  const { open, decided } = progress(subject)
  if (open > 0 || decided === 0) return null
  const now = live(subject)
  const off = rejected(subject)
  const items = itemsOf(subject)
  const ids = (keep: (item: Item, id: Id) => boolean) => items.filter(([id, item]) => keep(item, id)).map(([id]) => id)
  return {
    decided: ids((item, id) => now.has(id) && item.kind === 'fork' && item.decidedBy === 'user'),
    world: ids((item, id) => now.has(id) && item.kind === 'fork' && item.decidedBy === 'world'),
    outcomes: ids((item, id) => now.has(id) && item.kind === 'outcome'),
    dangers: ids((item, id) => item.kind === 'danger' && !off.has(id)),
  }
}
