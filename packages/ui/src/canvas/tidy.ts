// Tidy: the whole subject laid out again, left to right, with d3-dag's layered layout (Sugiyama), which crossed
// fewest branches on random decision graphs (docs/sources.md). An explicit gesture: a global layout moves nearly
// every box, so it never runs on its own. Pure.
import { parseId, type Id, type Point, type Size, type Subject } from '@aplat/engine'
import { graphConnect, sugiyama, type GraphNode } from 'd3-dag'
import { itemsOf } from './boxes.ts'

/** A column: a fork with its branch labels, then the gap; rows keep the gap between boxes and their notes. */
const COLUMN = 400
const GAP = 24
const NOTE = 16

/**
 * Where tidy puts each fork, outcome, note and danger: forks and outcomes in layers along their branches, each with
 * its notes and dangers stacked under it; boxes no branch touches below the rest. Frames stay where they are.
 */
export function tidy(subject: Subject, size: (id: Id) => Size): Map<Id, Point> {
  const items = itemsOf(subject)
  const notes = (id: Id) =>
    items.filter(([, item]) => (item.kind === 'note' || item.kind === 'danger') && item.on === id)
  // A box's band: itself, then each of its notes and dangers under it.
  const band = (id: Id) => notes(id).reduce((h, [note]) => h + GAP + size(note).h, size(id).h)
  const links = items.flatMap(([id, item]) =>
    item.kind === 'fork'
      ? [...new Set(item.branches.flatMap((b) => (b.to ? [b.to] : [])))].map((to): [Id, Id] => [id, to])
      : [],
  )
  const at = new Map<Id, Point>()
  const put = (id: Id, x: number, y: number) => {
    at.set(id, { x: Math.round(x), y: Math.round(y) })
    let below = y + size(id).h
    for (const [note] of notes(id)) {
      at.set(note, { x: Math.round(x + NOTE), y: Math.round(below + GAP) })
      below += GAP + size(note).h
    }
  }
  let bottom = -GAP
  if (links.length > 0) {
    const graph = graphConnect()(links)
    // Laid out top to bottom, then turned: a layer is a column, a box's band its height across the layer.
    const layout = sugiyama()
      .nodeSize((node: GraphNode<string, [Id, Id]> | undefined): readonly [number, number] => {
        const id = node ? parseId(node.data) : null
        return [id ? band(id) : 0, COLUMN - GAP]
      })
      .gap([GAP, GAP])
    layout(graph)
    for (const node of graph.nodes()) {
      const id = parseId(node.data)
      if (!id) continue
      put(id, node.y - (COLUMN - GAP) / 2, node.x - band(id) / 2)
      bottom = Math.max(bottom, node.x + band(id) / 2)
    }
  }
  for (const [id, item] of items) {
    if (at.has(id) || item.kind === 'frame' || ((item.kind === 'note' || item.kind === 'danger') && item.on)) continue
    put(id, 0, bottom + GAP)
    bottom += GAP + band(id)
  }
  return at
}
