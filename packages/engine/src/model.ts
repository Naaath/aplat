// The subject format (docs/format.md): the subject, its items, the operations and the log.

declare const brand: unique symbol
type Brand<T, B extends string> = T & { readonly [brand]: B }

/** An item id: lowercase letters then digits (`f1`, `fr12`), so it never reads as `title` or `framing`. */
export type Id = Brand<string, 'Id'>

export function isId(raw: string): raw is Id {
  return /^[a-z]+[0-9]+$/.test(raw)
}

export function parseId(raw: string): Id | null {
  return isId(raw) ? raw : null
}

/** The subject's own fields, which a path names without an item. */
const TOP = ['title', 'framing.destination', 'framing.given', 'framing.excluded', 'framing.later'] as const
export type Top = (typeof TOP)[number]

/** An item's fields as paths name them; `$item` is the whole item. */
const FIELDS = [
  '$item',
  'kind',
  'text',
  'decidedBy',
  'irreversible',
  'premortem',
  'opposite',
  'tripwire',
  'probe',
  'recommended',
  'chosen',
  'branches.0.label',
  'branches.0.to',
  'branches.1.label',
  'branches.1.to',
  'on',
  'at',
  'size',
] as const
export type Field = (typeof FIELDS)[number]

/** One field of the subject: a `Top`, or `<id>.<field>`. */
export type Path = Top | `${string}.${Field}`

export function isTop(raw: string): raw is Top {
  return TOP.some((top) => top === raw)
}

function isPath(raw: string): raw is Path {
  const dot = raw.indexOf('.')
  return isTop(raw) || (isId(raw.slice(0, dot)) && FIELDS.some((field) => field === raw.slice(dot + 1)))
}

export function parsePath(raw: string): Path | null {
  return isPath(raw) ? raw : null
}

/** The item field a path names; `null` for a `Top`. */
export function fieldOf(path: Path): Field | null {
  return FIELDS.find((field) => field === path.slice(path.indexOf('.') + 1)) ?? null
}

export type Actor = 'user' | `agent:${string}`

export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json }

export type Point = { x: number; y: number }
export type Size = { w: number; h: number }
export type BranchIndex = 0 | 1
export type Branch = { label: string; to: Id | null }

/** Every field of every kind is always present; an unset value is `null`, an unplaced box has `at: null`. */
export type Fork = {
  kind: 'fork'
  text: string
  decidedBy: 'user' | 'world'
  irreversible: boolean
  premortem: string | null
  opposite: string | null
  tripwire: string | null
  probe: string | null
  recommended: BranchIndex | null
  chosen: BranchIndex | null
  branches: [Branch, Branch]
  at: Point | null
}
export type Outcome = { kind: 'outcome'; text: string; at: Point | null }
export type Note = { kind: 'note'; text: string; on: Id | null; at: Point | null }
export type Danger = { kind: 'danger'; text: string; on: Id | null; at: Point | null }
export type Frame = { kind: 'frame'; text: string; at: Point | null; size: Size | null }
export type Item = Fork | Outcome | Note | Danger | Frame

export type Later = { text: string; revisitWhen: string }
export type Framing = { destination: string; given: string[]; excluded: string[]; later: Later[] }

export const FORMAT_VERSION = 1

export type Subject = {
  formatVersion: typeof FORMAT_VERSION
  version: number
  title: string
  framing: Framing
  items: Record<Id, Item>
}

export function empty(): Subject {
  return {
    formatVersion: FORMAT_VERSION,
    version: 0,
    title: '',
    framing: { destination: '', given: [], excluded: [], later: [] },
    items: {},
  }
}

export type Op =
  | { type: 'create'; id: Id; item: Item }
  | { type: 'delete'; id: Id }
  | { type: 'set'; path: Path; value: Json }
  | { type: 'connect'; fork: Id; branch: BranchIndex; to: Id | null }
  | { type: 'decide'; fork: Id; branch: BranchIndex }
  | { type: 'reopen'; fork: Id }
  | { type: 'done' }

/** An undo or a redo of entry `v`, always alone in its request: docs/format.md, "Undo and redo". */
export type Revert = { type: 'undo'; v: number } | { type: 'redo'; v: number }

/** What a request or an entry does: operations applied in order, or one undo or redo. */
export type Ops = Op[] | [Revert]

/** One path an entry changed, from one value to another; `null` on `$item` means absent. */
export type Change = { path: Path; from: Json; to: Json }

/** A log entry as the engine reads it; the owner also stamps `at`, `key` and `hash`. */
export type Entry = {
  formatVersion: typeof FORMAT_VERSION
  v: number
  actor: Actor
  base: number
  ops: Ops
  patch: Change[]
}

/** A request: the version its actor last saw, and the operations to apply all together or not at all. */
export type Request = { base: number; ops: Ops }
