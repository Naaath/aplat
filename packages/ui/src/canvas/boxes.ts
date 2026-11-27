// The subject as React Flow draws it: one node per item, one edge per branch or attachment. Pure.
import {
  parseId,
  place,
  type Actor,
  type BranchIndex,
  type Fork,
  type Id,
  type Item,
  type Point,
  type Ranked,
  type Size,
  type Subject,
  type Warning,
} from '@aplat/engine'
import { MarkerType, type Edge, type Node } from '@xyflow/react'
import type { Lines } from './measure.ts'
import { ADVICE, boxName, counted, WORDS } from './words.ts'

export type BoxNode = Node<{ id: Id }, Item['kind']>

/** How a branch is drawn: what the user picked, what that rejected, what the agent recommends. */
export type BranchState = keyof typeof ADVICE

type BranchData = {
  state: BranchState
  /** The fork itself is rejected: its wires recede with it. */
  dim: boolean
}
export type BranchEdge = Edge<BranchData, 'branch'>
export type AttachmentEdge = Edge<{ danger: boolean; dim: boolean }, 'attachment'>

const FAMILY = "'Atkinson Hyperlegible', system-ui, sans-serif"
/** The fonts the boxes write in, which the canvas loads before it measures anything. */
export const FONTS = [`700 14px ${FAMILY}`, `italic 400 14px ${FAMILY}`, `400 13px ${FAMILY}`, `700 13px ${FAMILY}`]

/** How a fork is drawn: its box, and where each branch leaves it, in px from its top. */
export type ForkShape = Size & { ports: [number, number] }

/** A branch label's height: as many 16 px lines as its text takes in 146 px, bold as it is once chosen. */
const labelHeight = (label: string, lines: Lines) => 6 + 16 * lines(`✓ ${label}`, `700 13px ${FAMILY}`, 146)

/**
 * A fork: 220 wide, as tall as its text between the rows its corner tags sit in, and as tall as its two branch
 * labels one above the other, centred together on its middle, so neither label is ever cut and the two never meet.
 */
export function forkShape(fork: Fork, lines: Lines): ForkShape {
  const font = fork.decidedBy === 'world' ? `italic 400 14px ${FAMILY}` : `700 14px ${FAMILY}`
  const text = 28 + 17 * lines(fork.text, font, 174)
  const [a, b] = [labelHeight(fork.branches[0].label, lines), labelHeight(fork.branches[1].label, lines)]
  const h = Math.max(64, text, a + b + 8)
  const top = (h - a - b - 4) / 2
  return { w: 220, h, ports: [top + a / 2, top + a + 4 + b / 2] }
}

/**
 * Each box as the page draws it, as tall as its text (docs/format.md "The snapshot"): an outcome 200 wide, a note or
 * a danger 240 wide under its kind and above its foot.
 */
function sizeOf(item: Item, lines: Lines): Size {
  if (item.kind === 'fork') return forkShape(item, lines)
  if (item.kind === 'note' || item.kind === 'danger') {
    return { w: 240, h: 56 + 16 * lines(item.text, `400 13px ${FAMILY}`, 222) }
  }
  if (item.kind === 'frame') return item.size ?? { w: 400, h: 260 }
  return { w: 200, h: Math.max(48, 20 + 16 * lines(item.text, `400 13px ${FAMILY}`, 162)) }
}

/** How wide a fork or an outcome grows at the overview: its column, up to the 24 px gap before the next. */
const WIDE = 376

/** The destination as the canvas anchors it: a box 60 left of the first fork nothing leads to, level with it. */
export type Anchor = Point & Size & { root: Id }

/**
 * Where the destination is drawn: before the first fork from the left that no branch leads to, where the reading
 * starts, as tall as its text under its kind; nothing without a destination or a fork. Pure.
 */
export function anchorOf(subject: Subject, boxes: readonly { id: Id; at: Point; h: number }[], lines: Lines) {
  const text = subject.framing.destination.trim()
  const led = new Set(
    itemsOf(subject).flatMap(([, item]) => (item.kind === 'fork' ? item.branches.map((b) => b.to) : [])),
  )
  const roots = boxes.filter(({ id }) => subject.items[id]?.kind === 'fork' && !led.has(id))
  const root = roots.toSorted((a, b) => a.at.x - b.at.x || a.at.y - b.at.y)[0]
  if (!text || !root) return null
  const h = 46 + 17 * lines(text, `700 14px ${FAMILY}`, 272)
  return { root: root.id, w: 300, h, x: root.at.x - 360, y: root.at.y + root.h / 2 - h / 2 } satisfies Anchor
}

/** What place() keeps clear around a box: a fork's or an outcome's whole column, where it widens at the overview. */
export function room(item: Item, lines: Lines): Size {
  const size = sizeOf(item, lines)
  return item.kind === 'fork' || item.kind === 'outcome' ? { ...size, w: WIDE } : size
}

export function branchState(fork: Fork, branch: BranchIndex): BranchState {
  if (fork.decidedBy === 'world') return 'world'
  if (fork.chosen === branch) return 'chosen'
  if (fork.chosen !== null) return 'rejected'
  return fork.recommended === branch ? 'recommended' : 'open'
}

/** The items with their ids, which `Object.entries` widens to strings. */
export function itemsOf(subject: Subject): [Id, Item][] {
  return Object.entries(subject.items).flatMap(([raw, item]): [Id, Item][] => {
    const id = parseId(raw)
    return id ? [[id, item]] : []
  })
}

/**
 * Where each box is drawn (`at`): its own `at`; else where this page drew it before, so an incoming change never
 * moves a box under the user; else where the engine places it. `drawn` remembers every unplaced box's spot, and
 * keeps it while the box is placed, so a placing the owner refuses puts the box back where it was, and forgets
 * it once the box is deleted, so an item created later with its id is placed next to what it hangs from.
 */
export function layout(
  subject: Subject,
  remembered: ReadonlyMap<Id, Point>,
  lines: Lines,
): { at: Map<Id, Point>; drawn: Map<Id, Point> } {
  const items = itemsOf(subject)
  const drawn = new Map([...remembered].filter(([id]) => id in subject.items))
  const anchored: Subject = {
    ...subject,
    items: Object.fromEntries(items.map(([id, item]) => [id, { ...item, at: item.at ?? drawn.get(id) ?? null }])),
  }
  const placed = place(anchored, (id) => {
    const item = anchored.items[id]
    return item ? room(item, lines) : { w: 0, h: 0 }
  })
  const unplaced = items.flatMap(([id, item]): [Id, Point][] =>
    item.at === null ? [[id, drawn.get(id) ?? placed[id] ?? { x: 0, y: 0 }]] : [],
  )
  const kept = new Map([...drawn, ...unplaced])
  return { at: new Map(items.map(([id, item]) => [id, item.at ?? kept.get(id) ?? { x: 0, y: 0 }])), drawn: kept }
}

type Order = { rank: number; first: Ranked | undefined; same: boolean }

// The warnings' words are the marker's description, so a screen reader hears them once; the name counts them.
function ariaLabel(
  item: Item,
  rejected: boolean,
  fresh: boolean,
  creator: Actor | undefined,
  warnings: readonly Warning[],
  { rank, first, same }: Order,
): string {
  const parts = [boxName(item)]
  if (creator && (item.kind === 'note' || item.kind === 'danger')) parts.push(WORDS.box.by(creator))
  if (item.kind === 'fork' && item.chosen !== null) parts.push(WORDS.box.decided(item.branches[item.chosen].label))
  if (item.kind === 'fork' && item.irreversible) parts.push(WORDS.box.irreversible)
  if (rank > 0) parts.push(WORDS.box.rank(rank))
  if (first) parts.push(WORDS.box.next(first))
  if (same) parts.push(WORDS.box.changesNothing)
  if (rejected) parts.push(WORDS.box.rejected)
  if (fresh) parts.push(WORDS.box.fresh)
  if (warnings.length > 0) parts.push(counted(warnings))
  return parts.join(', ')
}

type Drawn = {
  rejected: ReadonlySet<Id>
  fresh: ReadonlySet<Id>
  createdBy: ReadonlyMap<Id, Actor>
  warnings: ReadonlyMap<Id, readonly Warning[]>
  at: ReadonlyMap<Id, Point>
  ranking: readonly Ranked[]
  changesNothing: ReadonlySet<Id>
  /** At the overview, forks and outcomes widen into the room their branch labels leave (zoom.ts). */
  wide: boolean
}

/**
 * The nodes, keeping from the previous ones what React Flow owns: selection, measures, a drag in progress. They come
 * in the order Tab walks them: the ranked forks in ranked order, then the rest in the order of `items`.
 */
export function toNodes(
  subject: Subject,
  { rejected, fresh, createdBy, warnings, at, ranking, changesNothing, wide }: Drawn,
  previous: readonly BoxNode[],
  lines: Lines,
): BoxNode[] {
  const before = new Map(previous.map((node) => [node.id, node]))
  const rank = new Map(ranking.map((ranked, index) => [ranked.fork, index + 1]))
  const order = (id: Id) => rank.get(id) ?? rank.size + 1
  return itemsOf(subject)
    .toSorted(([a], [b]) => order(a) - order(b))
    .map(([id, item]): BoxNode => {
      const old = before.get(id)
      const size = sizeOf(item, lines)
      const width = wide && (item.kind === 'fork' || item.kind === 'outcome') ? WIDE : size.w
      const height = size.h
      return {
        id,
        type: item.kind,
        data: { id },
        position: old?.dragging ? old.position : (at.get(id) ?? { x: 0, y: 0 }),
        width,
        height,
        zIndex: item.kind === 'frame' ? -1 : 0,
        ariaLabel: ariaLabel(item, rejected.has(id), fresh.has(id), createdBy.get(id), warnings.get(id) ?? [], {
          rank: rank.get(id) ?? 0,
          first: ranking[0]?.fork === id ? ranking[0] : undefined,
          same: changesNothing.has(id),
        }),
        selected: old?.selected,
        dragging: old?.dragging,
        measured: old?.measured,
      }
    })
}

export function toEdges(subject: Subject, rejected: ReadonlySet<Id>): (BranchEdge | AttachmentEdge)[] {
  return itemsOf(subject).flatMap(([id, item]): (BranchEdge | AttachmentEdge)[] => {
    if (item.kind === 'note' || item.kind === 'danger') {
      if (item.on === null || !subject.items[item.on]) return []
      const dim = rejected.has(id)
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
          data: { state, dim: rejected.has(id) },
        },
      ]
    })
  })
}
