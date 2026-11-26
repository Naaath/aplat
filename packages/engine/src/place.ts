import { forksOf, itemsOf } from './graph.ts'
import type { Id, Point, Subject } from './model.ts'

const COLUMN = 290
const ROW = 76
const WIDTH = 200
const NOTE = { x: 20, y: ROW }

/**
 * Where to draw each unplaced item (`at: null`), next to what it hangs from, as docs/format.md "The snapshot"
 * says. Nothing is written: the page draws these positions until a gesture places the box.
 */
export function place(subject: Subject): Record<Id, Point> {
  const boxes = new Map<Id, Point>()
  for (const [id, item] of itemsOf(subject)) if (item.at && item.kind !== 'frame') boxes.set(id, item.at)
  const placed: Record<Id, Point> = {}
  const parent = (id: Id): { from: Id; offset: Point } | undefined => {
    const item = subject.items[id]
    if ((item?.kind === 'note' || item?.kind === 'danger') && item.on && subject.items[item.on]) {
      return { from: item.on, offset: NOTE }
    }
    for (const [fork, { branches }] of forksOf(subject)) {
      const b = branches.findIndex((branch) => branch.to === id)
      if (b >= 0) return { from: fork, offset: { x: COLUMN, y: b * ROW } }
    }
    return undefined
  }
  const at = (id: Id) => boxes.get(id) ?? placed[id] ?? subject.items[id]?.at ?? undefined
  const pending = new Set(
    itemsOf(subject)
      .filter(([, item]) => !item.at)
      .map(([id]) => id),
  )
  // Next: an item whose parent is placed; else one with no parent, which starts below everything.
  const next = () =>
    [...pending].find((id) => {
      const from = parent(id)?.from
      return from !== undefined && at(from) !== undefined
    }) ??
    [...pending].find((id) => !parent(id)) ??
    [...pending][0]
  for (let id = next(); id !== undefined; id = next()) {
    const hang = parent(id)
    const origin = hang && at(hang.from)
    const lowest = Math.max(-ROW, ...[...boxes.values()].map((box) => box.y))
    const spot = origin ? { x: origin.x + hang.offset.x, y: origin.y + hang.offset.y } : { x: 0, y: lowest + ROW }
    while ([...boxes.values()].some((box) => Math.abs(box.x - spot.x) < WIDTH && Math.abs(box.y - spot.y) < ROW)) {
      spot.y += ROW
    }
    placed[id] = spot
    if (subject.items[id]?.kind !== 'frame') boxes.set(id, spot)
    pending.delete(id)
  }
  return placed
}
