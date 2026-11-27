// What only the mounted canvas can do, offered to the commands and the features beside it: the canvas registers
// itself on mount, and until then each call does nothing.
import type { Id, Item, Point } from '@aplat/engine'

type View = {
  /** Moves the canvas to a box and gives it the focus. */
  reach: (id: Id) => void
  /** Gives the focus to the first of these boxes still drawn, once the canvas has drawn the latest subject. */
  show: (ids: readonly Id[]) => void
  /** The whole subject, or as much of it as a legible zoom shows. */
  fit: () => void
  /** The selected boxes, or the whole subject when none is. */
  fitSelection: () => void
  deselect: () => void
  /** The middle of what the canvas shows, in its own coordinates: where a box created from the toolbar goes. */
  center: () => Point
  /** Where a new box goes from `at`: pushed down clear of the boxes drawn, as the engine places a box (`clearSpot`). */
  clear: (at: Point, item: Item) => Point
  /** The box selected on the canvas, if one is: what the toolbar's note and danger hang on. */
  selected: () => Id | null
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
  deselect: () => {},
  center: () => ({ x: 0, y: 0 }),
  clear: (at) => at,
  selected: () => null,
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
  deselect: () => mounted.deselect(),
  center: () => mounted.center(),
  clear: (at, item) => mounted.clear(at, item),
  selected: () => mounted.selected(),
  toCanvas: (x, y) => mounted.toCanvas(x, y),
  tidy: () => mounted.tidy(),
}
