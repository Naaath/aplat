// What lies past the canvas's edges: the forks and outcomes out of view, side by side, the nearest first. Pure.
import type { Id } from '@aplat/engine'

type Side = 'left' | 'right' | 'top' | 'bottom'

type View = { x: number; y: number; zoom: number; width: number; height: number }
type Box = { id: Id; x: number; y: number; w: number; h: number; fresh: boolean }
export type Beyond = { side: Side; count: number; fresh: number; nearest: Id }

/**
 * The boxes wholly out of view, grouped by the edge they lie past (the axis they are furthest out on), each group
 * with how many are new and the one nearest the view.
 */
export function beyond(view: View, boxes: readonly Box[]): Beyond[] {
  const [left, top] = [-view.x / view.zoom, -view.y / view.zoom]
  const [right, bottom] = [left + view.width / view.zoom, top + view.height / view.zoom]
  const sides = new Map<Side, Beyond & { distance: number }>()
  for (const box of boxes) {
    const out: [Side, number][] = [
      ['left', left - (box.x + box.w)],
      ['right', box.x - right],
      ['top', top - (box.y + box.h)],
      ['bottom', box.y - bottom],
    ]
    const [side, distance] = out.toSorted((a, b) => b[1] - a[1])[0] ?? ['left', 0]
    if (distance <= 0) continue
    const group = sides.get(side)
    const fresh = box.fresh ? 1 : 0
    if (!group) sides.set(side, { side, count: 1, fresh, nearest: box.id, distance })
    else {
      group.count += 1
      group.fresh += fresh
      if (distance < group.distance) Object.assign(group, { nearest: box.id, distance })
    }
  }
  return [...sides.values()].map(({ side, count, fresh, nearest }) => ({ side, count, fresh, nearest }))
}
