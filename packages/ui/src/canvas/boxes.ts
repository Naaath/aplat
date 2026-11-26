// The subject as React Flow draws it: one node per item, one edge per branch or attachment. Pure.
import {
  parseId,
  place,
  type BranchIndex,
  type Fork,
  type Id,
  type Item,
  type Point,
  type Subject,
} from '@aplat/engine'
import { MarkerType, type Edge, type Node } from '@xyflow/react'

export type BoxNode = Node<{ id: Id }, Item['kind']>

/** How a branch is drawn: what the user picked, what that rejected, what the agent recommends. */
export type BranchState = 'chosen' | 'rejected' | 'recommended' | 'open' | 'world'

type BranchData = {
  branch: BranchIndex
  label: string
  state: BranchState
  /** The fork itself is rejected: its wires recede with it. */
  dim: boolean
  /** Both branches lead to the same box: their labels part. */
  shared: boolean
}
export type BranchEdge = Edge<BranchData, 'branch'>
export type AttachmentEdge = Edge<{ danger: boolean; dim: boolean }, 'attachment'>

// place() lays boxes 290 apart across and 76 down; these sizes keep them from touching.
const SIZE: Record<Item['kind'], { width: number; height: number }> = {
  fork: { width: 200, height: 62 },
  outcome: { width: 180, height: 44 },
  note: { width: 170, height: 50 },
  danger: { width: 170, height: 50 },
  frame: { width: 400, height: 260 },
}

/** Where each branch leaves its fork, as a share of its height. */
export const PORTS = ['24%', '76%'] as const

const KIND: Record<Item['kind'], string> = {
  fork: 'Fork',
  outcome: 'Outcome',
  note: 'Note',
  danger: 'Danger',
  frame: 'Frame',
}

export function branchState(fork: Fork, branch: BranchIndex): BranchState {
  if (fork.decidedBy === 'world') return 'world'
  if (fork.chosen === branch) return 'chosen'
  if (fork.chosen !== null) return 'rejected'
  return fork.recommended === branch ? 'recommended' : 'open'
}

/** The items with their ids, which `Object.entries` widens to strings. */
function itemsOf(subject: Subject): [Id, Item][] {
  return Object.entries(subject.items).flatMap(([raw, item]): [Id, Item][] => {
    const id = parseId(raw)
    return id ? [[id, item]] : []
  })
}

/** A fork or an outcome off every live path; a note or a danger on one. */
export function isRejected(id: Id, item: Item, live: ReadonlySet<Id>, subject: Subject): boolean {
  if (item.kind === 'fork' || item.kind === 'outcome') return !live.has(id)
  if (item.kind === 'frame' || item.on === null) return false
  const on = subject.items[item.on]
  return (on?.kind === 'fork' || on?.kind === 'outcome') && !live.has(item.on)
}

/**
 * Where each box is drawn: its `at`; else where this page drew it before, so an incoming change never moves a box
 * under the user; else where the engine places it.
 */
export function layout(subject: Subject, drawn: ReadonlyMap<Id, Point>): Map<Id, Point> {
  const items = itemsOf(subject)
  const anchored: Subject = {
    ...subject,
    items: Object.fromEntries(items.map(([id, item]) => [id, { ...item, at: item.at ?? drawn.get(id) ?? null }])),
  }
  const placed = place(anchored)
  return new Map(items.map(([id, item]) => [id, item.at ?? drawn.get(id) ?? placed[id] ?? { x: 0, y: 0 }]))
}

function ariaLabel(item: Item, rejected: boolean, fresh: boolean): string {
  const kind = item.kind === 'fork' && item.decidedBy === 'world' ? 'World fork' : KIND[item.kind]
  const parts = [`${kind}: ${item.text}`]
  if (item.kind === 'fork' && item.chosen !== null) parts.push(`decided: ${item.branches[item.chosen].label}`)
  if (item.kind === 'fork' && item.irreversible) parts.push('irreversible')
  if (rejected) parts.push('rejected')
  if (fresh) parts.push('new since your last Done')
  return parts.join(', ')
}

type Drawn = { live: ReadonlySet<Id>; fresh: ReadonlySet<Id>; at: ReadonlyMap<Id, Point> }

/** The nodes, keeping from the previous ones what React Flow owns: selection, measures, a drag in progress. */
export function toNodes(subject: Subject, { live, fresh, at }: Drawn, previous: readonly BoxNode[]): BoxNode[] {
  const before = new Map(previous.map((node) => [node.id, node]))
  return itemsOf(subject).map(([id, item]): BoxNode => {
    const old = before.get(id)
    const { width, height } =
      item.kind === 'frame' && item.size ? { width: item.size.w, height: item.size.h } : SIZE[item.kind]
    return {
      id,
      type: item.kind,
      data: { id },
      position: old?.dragging ? old.position : (at.get(id) ?? { x: 0, y: 0 }),
      width,
      height,
      zIndex: item.kind === 'frame' ? -1 : 0,
      ariaLabel: ariaLabel(item, isRejected(id, item, live, subject), fresh.has(id)),
      selected: old?.selected,
      dragging: old?.dragging,
      measured: old?.measured,
    }
  })
}

export function toEdges(subject: Subject, live: ReadonlySet<Id>): (BranchEdge | AttachmentEdge)[] {
  return itemsOf(subject).flatMap(([id, item]): (BranchEdge | AttachmentEdge)[] => {
    if (item.kind === 'note' || item.kind === 'danger') {
      if (item.on === null || !subject.items[item.on]) return []
      const dim = isRejected(id, item, live, subject)
      return [
        {
          id: `${id}.on`,
          type: 'attachment',
          source: id,
          target: item.on,
          data: { danger: item.kind === 'danger', dim },
        },
      ]
    }
    if (item.kind !== 'fork') return []
    const shared = item.branches[0].to !== null && item.branches[0].to === item.branches[1].to
    return ([0, 1] as const).flatMap((branch): BranchEdge[] => {
      const to = item.branches[branch].to
      if (to === null || !subject.items[to]) return []
      const state = branchState(item, branch)
      return [
        {
          id: `${id}.${branch}`,
          type: 'branch',
          source: id,
          sourceHandle: `b${branch}`,
          target: to,
          markerEnd: { type: MarkerType.ArrowClosed, color: `var(--${state === 'chosen' ? 'chosen' : 'muted'})` },
          data: {
            branch,
            label: item.branches[branch].label,
            state,
            dim: !live.has(id),
            shared,
          },
        },
      ]
    })
  })
}
