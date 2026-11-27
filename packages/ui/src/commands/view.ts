// What only the mounted canvas can do, offered to the features beside it: the canvas registers itself on mount.
import type { Id } from '@aplat/engine'

type View = {
  /** Moves the canvas to a box and selects it. */
  reach: (id: Id) => void
}

let mounted: View = { reach: () => {} }

export const mountView = (view: View) => {
  mounted = view
}

export const reach = (id: Id) => mounted.reach(id)
