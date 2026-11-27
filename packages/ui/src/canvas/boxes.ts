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

export type BoxNode = Node<{ id: Id }, Item['kind']>

/** How a branch is drawn: what the user picked, what that rejected, what the agent recommends. */
export type BranchState = 'chosen' | 'rejected' | 'recommended' | 'open' | 'world'

type BranchData = {
  state: BranchState
  /** The fork itself is rejected: its wires recede with it. */
  dim: boolean
}
export type BranchEdge = Edge<BranchData, 'branch'>
export type AttachmentEdge = Edge<{ danger: boolean; dim: boolean }, 'attachment'>

/**
 * Each box as the page draws it, which place() keeps 12 apart (docs/format.md "The snapshot"). A fork is narrower
 * than the 400 px column by the 180 px its branch labels need; a note or a danger is as tall as its kind, up to six
 * lines of about 36 characters, and its foot.
 */
function sizeOf(item: Item): Size {
  if (item.kind === 'note' || item.kind === 'danger') {
    return { w: 240, h: 56 + 16 * Math.min(6, Math.max(1, Math.ceil(item.text.length / 36))) }
  }
  if (item.kind === 'frame') return item.size ?? { w: 400, h: 260 }
  return item.kind === 'fork' ? { w: 220, h: 64 } : { w: 200, h: 48 }
}

/** Where each branch leaves its fork, as a share of its height: further apart than two two-line labels are tall. */
export const PORTS = ['18%', '82%'] as const

const KIND: Record<Item['kind'], string> = {
  fork: 'Fork',
  outcome: 'Outcome',
  note: 'Note',
  danger: 'Danger',
  frame: 'Frame',
}

/** Each warning in plain words; `branch` names the branch it flags, if any. */
const SAY: Record<Warning['warning'], (branch: string) => string> = {
  'same-target': () => 'Both branches lead to the same box: deciding changes nothing',
  'empty-port': (branch) => `${branch} leads nowhere yet`,
  'empty-label': (branch) => `No label on ${branch}`,
  'duplicate-labels': () => 'Both branches carry the same label',
  'unreachable-outcome': () => 'No branch leads here',
  'recommended-without-note': (branch) => `The agent recommends ${branch} with no note to back it`,
  'recommended-without-danger': (branch) => `${branch} leads to a box with no danger`,
  'irreversible-without-danger': () => 'Irreversible, with no danger attached',
}

/** A warning in plain words, naming its branch by its label, or by its place when the label is empty or both share it. */
export function say({ warning, branch }: Warning, item: Item): string {
  const labels = item.kind === 'fork' ? item.branches.map((one) => one.label.trim()) : []
  const label = branch === null ? '' : (labels[branch] ?? '')
  return SAY[warning](label && labels[0] !== labels[1] ? `“${label}”` : `Branch ${branch === 1 ? 2 : 1}`)
}

/** Who created an item, as its box says it: one name for every agent. */
export const who = (actor: Actor) => (actor === 'user' ? 'you' : 'the agent')

export const counted = (warnings: readonly Warning[]) => `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`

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
): { at: Map<Id, Point>; drawn: Map<Id, Point> } {
  const items = itemsOf(subject)
  const drawn = new Map([...remembered].filter(([id]) => id in subject.items))
  const anchored: Subject = {
    ...subject,
    items: Object.fromEntries(items.map(([id, item]) => [id, { ...item, at: item.at ?? drawn.get(id) ?? null }])),
  }
  const placed = place(anchored, (id) => {
    const item = anchored.items[id]
    return item ? sizeOf(item) : { w: 0, h: 0 }
  })
  const unplaced = items.flatMap(([id, item]): [Id, Point][] =>
    item.at === null ? [[id, drawn.get(id) ?? placed[id] ?? { x: 0, y: 0 }]] : [],
  )
  const kept = new Map([...drawn, ...unplaced])
  return { at: new Map(items.map(([id, item]) => [id, item.at ?? kept.get(id) ?? { x: 0, y: 0 }])), drawn: kept }
}

/** A box as the page names it: its kind, then its text. */
export const boxName = (item: Item) =>
  `${item.kind === 'fork' && item.decidedBy === 'world' ? 'World fork' : KIND[item.kind]}: ${item.text}`

/**
 * Why the first fork of the ranking comes first. `short` fits the box's border: "2+", since either branch rejects 2;
 * and nothing for an irreversible fork, whose Irreversible flag already says it.
 */
export function why({ irreversible, rejects }: Ranked, short = false): string {
  if (irreversible) return short ? '' : 'irreversible'
  if (rejects === 0) return 'first from the left'
  const outcomes = `outcome${rejects === 1 ? '' : 's'}`
  return short ? `rejects ${rejects}+ ${outcomes}` : `rejects ${rejects} ${outcomes} whichever branch`
}

export const SAME = 'Both branches lead to the same thing'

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
  if (creator && (item.kind === 'note' || item.kind === 'danger')) parts.push(`by ${who(creator)}`)
  if (item.kind === 'fork' && item.chosen !== null) parts.push(`decided: ${item.branches[item.chosen].label}`)
  if (item.kind === 'fork' && item.irreversible) parts.push('irreversible')
  if (rank > 0) parts.push(`rank ${rank}`)
  if (first) parts.push(`next: ${why(first)}`)
  if (same) parts.push(`changes nothing: ${SAME.toLowerCase()}`)
  if (rejected) parts.push('rejected')
  if (fresh) parts.push('new since your last Done')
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
}

/**
 * The nodes, keeping from the previous ones what React Flow owns: selection, measures, a drag in progress. They come
 * in the order Tab walks them: the ranked forks in ranked order, then the rest in the order of `items`.
 */
export function toNodes(
  subject: Subject,
  { rejected, fresh, createdBy, warnings, at, ranking, changesNothing }: Drawn,
  previous: readonly BoxNode[],
): BoxNode[] {
  const before = new Map(previous.map((node) => [node.id, node]))
  const rank = new Map(ranking.map((ranked, index) => [ranked.fork, index + 1]))
  const order = (id: Id) => rank.get(id) ?? rank.size + 1
  return itemsOf(subject)
    .toSorted(([a], [b]) => order(a) - order(b))
    .map(([id, item]): BoxNode => {
      const old = before.get(id)
      const { w: width, h: height } = sizeOf(item)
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
