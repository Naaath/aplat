import { forksOf, itemsOf } from './graph.ts'
import type { Id, Point, Size, Subject } from './model.ts'

const COLUMN = 400
const ROW = 88
const GAP = 24
const NOTE = { x: 16, y: ROW }

/**
 * Where to draw each unplaced item (`at: null`), next to what it hangs from, as docs/format.md "The snapshot"
 * says; `size` is each box as the page draws it. Nothing is written: the page draws these positions until a
 * gesture places the box.
 */
export function place(subject: Subject, size: (id: Id) => Size): Record<Id, Point> {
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
    const own = size(id)
    const bottom = Math.max(-GAP, ...[...boxes].map(([other, box]) => box.y + size(other).h))
    const spot = clearSpot(
      boxes,
      size,
      origin ? { x: origin.x + hang.offset.x, y: origin.y + hang.offset.y } : { x: 0, y: bottom + GAP },
      own,
    )
    placed[id] = spot
    if (subject.items[id]?.kind !== 'frame') boxes.set(id, spot)
    pending.delete(id)
  }
  return placed
}

/**
 * Where a box of size `own` goes from `spot`, clear of `boxes`: the first box it would come within GAP of pushes it
 * down to GAP below that box, until none does, so the tags on two boxes' borders, 12 out of each, never meet.
 */
export function clearSpot(boxes: ReadonlyMap<Id, Point>, size: (id: Id) => Size, spot: Point, own: Size): Point {
  const at = { ...spot }
  for (let blocker = blocking(boxes, size, at, own); blocker; blocker = blocking(boxes, size, at, own)) {
    at.y = blocker.y + blocker.h + GAP
  }
  return at
}

function blocking(
  boxes: ReadonlyMap<Id, Point>,
  size: (id: Id) => Size,
  spot: Point,
  own: Size,
): { y: number; h: number } | undefined {
  for (const [id, box] of boxes) {
    const { w, h } = size(id)
    const apart =
      box.x + w + GAP <= spot.x ||
      spot.x + own.w + GAP <= box.x ||
      box.y + h + GAP <= spot.y ||
      spot.y + own.h + GAP <= box.y
    if (!apart) return { y: box.y, h }
  }
  return undefined
}
