import { cascade, forksOf } from './graph.ts'
import {
  isId,
  isTop,
  type Change,
  type Field,
  type Id,
  type Item,
  type Json,
  type Op,
  type Path,
  type Revert,
  type Subject,
} from './model.ts'
import { read, same, writable, write } from './patch.ts'

/** Each operation and its fields, as the table of docs/format.md lists them [guard: scripts/guards/operations.ts]. */
export const OPERATIONS = {
  create: ['id', 'item'],
  delete: ['id'],
  set: ['path', 'value'],
  connect: ['fork', 'branch', 'to'],
  decide: ['fork', 'branch'],
  reopen: ['fork'],
  done: [],
  undo: ['v'],
  redo: ['v'],
} as const satisfies {
  [T in (Op | Revert)['type']]: readonly Exclude<keyof Extract<Op | Revert, { type: T }>, 'type'>[]
}

/** Why one operation of a request cannot apply. */
export type OpProblem = 'no-such-item' | 'id-taken' | 'created-decided' | 'not-a-fork' | 'not-settable' | 'wrong-value'

type Check = (value: Json) => boolean

const isText: Check = (value) => typeof value === 'string'
const isNumber: Check = (value) => typeof value === 'number' && Number.isFinite(value)
const isList =
  (each: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(each)
const isRecord = (value: Json): value is { readonly [key: string]: Json } =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isShape =
  (shape: Record<string, Check>): Check =>
  (value) =>
    isRecord(value) &&
    Object.keys(value).length === Object.keys(shape).length &&
    Object.entries(shape).every(([key, check]) => key in value && check(value[key] ?? null))
const orNull =
  (check: Check): Check =>
  (value) =>
    value === null || check(value)

const COMMON = { text: isText, at: orNull(isShape({ x: isNumber, y: isNumber })) }
const isOn = orNull((value) => typeof value === 'string' && isId(value))
// People rarely agree on categories, so a note and a danger may swap kinds.
const isNoteOrDanger: Check = (value) => value === 'note' || value === 'danger'

/** What `set` may change, and the values each field takes. `chosen` has `decide`, a branch's `to` has `connect`. */
const SETTABLE: { [K in Item['kind'] | 'subject']: Record<string, Check> } = {
  subject: {
    title: isText,
    'framing.destination': isText,
    'framing.given': isList(isText),
    'framing.excluded': isList(isText),
    'framing.later': isList(isShape({ text: isText, revisitWhen: isText })),
  },
  fork: {
    ...COMMON,
    decidedBy: (value) => value === 'user' || value === 'world',
    irreversible: (value) => typeof value === 'boolean',
    premortem: orNull(isText),
    opposite: orNull(isText),
    tripwire: orNull(isText),
    probe: orNull(isText),
    recommended: orNull((value) => value === 0 || value === 1),
    'branches.0.label': isText,
    'branches.1.label': isText,
  },
  outcome: COMMON,
  note: { ...COMMON, on: isOn, kind: isNoteOrDanger },
  danger: { ...COMMON, on: isOn, kind: isNoteOrDanger },
  frame: { ...COMMON, size: orNull(isShape({ w: isNumber, h: isNumber })) },
}

type Draft = { subject: Subject; patch: Change[]; change: (path: Path, to: Json) => void }

// Records only what changes, in the order it changes.
function draftOf(subject: Subject): Draft {
  const patch: Change[] = []
  const change = (path: Path, to: Json) => {
    const from = read(subject, path)
    if (same(from, to)) return
    patch.push({ path, from, to })
    write(subject, path, to)
  }
  return { subject, patch, change }
}

function onFork(draft: Draft, id: Id, field: Field, to: Json): OpProblem | null {
  const item = draft.subject.items[id]
  if (!item) return 'no-such-item'
  if (item.kind !== 'fork') return 'not-a-fork'
  draft.change(`${id}.${field}`, to)
  return null
}

function set(draft: Draft, path: Path, value: Json): OpProblem | null {
  const [id = '', ...rest] = path.split('.')
  const item = isTop(path) || !isId(id) ? undefined : draft.subject.items[id]
  if (!isTop(path) && !item) return 'no-such-item'
  const check = SETTABLE[item?.kind ?? 'subject'][isTop(path) ? path : rest.join('.')]
  if (!check) return 'not-settable'
  if (!check(value)) return 'wrong-value'
  draft.change(path, value)
  return null
}

function apply(draft: Draft, op: Op): OpProblem | null {
  const subject = draft.subject
  switch (op.type) {
    case 'create':
      if (subject.items[op.id]) return 'id-taken'
      if (op.item.kind === 'fork' && op.item.chosen !== null) return 'created-decided'
      draft.change(`${op.id}.$item`, op.item)
      return null
    case 'delete': {
      if (!subject.items[op.id]) return 'no-such-item'
      const removed = cascade(subject, op.id)
      const ports = forksOf(subject)
        .filter(([id]) => !removed.has(id))
        .flatMap(([id, item]) =>
          item.branches.flatMap((branch, b) =>
            branch.to && removed.has(branch.to) ? [`${id}.branches.${b === 0 ? 0 : 1}.to` as const] : [],
          ),
        )
      removed.forEach((id) => draft.change(`${id}.$item`, null))
      ports.forEach((path) => draft.change(path, null))
      return null
    }
    case 'set':
      return set(draft, op.path, op.value)
    case 'connect':
      return onFork(draft, op.fork, `branches.${op.branch}.to`, op.to)
    case 'decide':
      return onFork(draft, op.fork, 'chosen', op.branch)
    case 'reopen':
      return onFork(draft, op.fork, 'chosen', null)
    case 'done':
      break
  }
  return null
}

/** Applies the operations in order, each on what the previous ones left: the new subject and its patch, or why one cannot. */
export function applyOps(
  subject: Subject,
  ops: readonly Op[],
): { subject: Subject; patch: Change[] } | { reason: OpProblem; op: number } {
  const draft = draftOf(writable(subject))
  for (const [index, op] of ops.entries()) {
    const reason = apply(draft, op)
    if (reason) return { reason, op: index }
  }
  return { subject: draft.subject, patch: draft.patch }
}
