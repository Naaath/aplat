// What only the mounted canvas can do, offered to the commands and the features beside it: the canvas registers
// itself on mount, and until then each call does nothing.
import type { Id } from '@aplat/engine'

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
}

const idle: View = { reach: () => {}, show: () => {}, fit: () => {}, fitSelection: () => {}, deselect: () => {} }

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
}
