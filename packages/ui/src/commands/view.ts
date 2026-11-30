// What only the mounted canvas can do, offered to the commands and the features beside it: the canvas registers
// itself on mount, and until then each call does nothing.
import type { Id, Point, Size } from '@aplat/engine'

type View = {
  /** Moves the canvas to a box and gives it the focus. */
  reach: (id: Id) => void
  /** Gives the focus to the first of these boxes still drawn, once the canvas has drawn the latest subject. */
  show: (ids: readonly Id[]) => void
  /** The whole subject, or as much of it as a legible zoom shows. */
  fit: () => void
  /** The selected boxes, or the whole subject when none is. */
  fitSelection: () => void
  select: (ids: readonly Id[]) => void
  /** Every box but the frames. */
  selectAll: () => void
  /** Brings a box to the middle, near enough to read. */
  goTo: (id: Id) => void
  /** The middle of what the canvas shows, in its own coordinates: where a tool used from the keyboard puts its box. */
  center: () => Point
  /** Where a box is drawn. */
  at: (id: Id) => Point | null
  /** The frame that holds these boxes and the notes and dangers on them. */
  around: (ids: readonly Id[]) => { at: Point; size: Size } | null
  /** Moves boxes by this much, in one request. */
  nudge: (ids: readonly Id[], by: Point) => void
  /** A point of the screen, in the canvas's coordinates. */
  toCanvas: (x: number, y: number) => Point
  /** Lays the whole subject out again, in one request. */
  tidy: () => void
}

const idle: View = {
  reach: () => {},
  show: () => {},
  fit: () => {},
  fitSelection: () => {},
  select: () => {},
  selectAll: () => {},
  goTo: () => {},
  center: () => ({ x: 0, y: 0 }),
  at: () => null,
  around: () => null,
  nudge: () => {},
  toCanvas: (x, y) => ({ x, y }),
  tidy: () => {},
}

let mounted: View = idle

export const mountView = (canvas: View) => {
  mounted = canvas
}

/** The mounted canvas's view, read at each call. */
export const view: View = {
  reach: (id) => mounted.reach(id),
  show: (ids) => mounted.show(ids),
  fit: () => mounted.fit(),
  fitSelection: () => mounted.fitSelection(),
  select: (ids) => mounted.select(ids),
  selectAll: () => mounted.selectAll(),
  goTo: (id) => mounted.goTo(id),
  center: () => mounted.center(),
  at: (id) => mounted.at(id),
  around: (ids) => mounted.around(ids),
  nudge: (ids, by) => mounted.nudge(ids, by),
  toCanvas: (x, y) => mounted.toCanvas(x, y),
  tidy: () => mounted.tidy(),
}
