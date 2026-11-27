import { targetOf, type Target } from './conflicts.ts'
import {
  empty,
  fieldOf,
  isId,
  isTop,
  type Actor,
  type BranchIndex,
  type Entry,
  type Field,
  type Id,
  type Json,
  type Path,
} from './model.ts'
import { applyPatch, read, replay, same } from './patch.ts'

export type Decision = { fork: Id; chosen: BranchIndex | null; label: string | null }
export type Written = { path: Path; found: Json; left: Json; now?: Json }
export type Removal = { id: Id; cascade: Id[] }
export type Report = { round: number; decisions: Decision[]; changes: Written[]; removed: Removal[] }
export type ReportAnswer = { ok: true; report: Report } | { ok: false; error: 'not-a-round'; detail: { round: number } }

/** An entry whose only operation is `done` closes a round. */
export const closes = (entry: Entry): boolean => entry.ops.length === 1 && entry.ops[0]?.type === 'done'

/** Done has a round to close once anyone wrote since the last `done`, or since the start when there is none. */
export const canClose = (log: readonly Entry[]): boolean => log.findLastIndex(closes) < log.length - 1

const POSITION = /\.(at|size)$/

/**
 * Who created each item that exists: the actor of the latest entry that wrote its `$item` from absent. An item
 * deleted and created again takes its later creator; an undo that brings back a deleted item writes that `$item`,
 * so the undoing actor becomes its creator.
 */
export function createdBy(log: readonly Entry[]): Map<Id, Actor> {
  const creators = new Map<Id, Actor>()
  for (const entry of log) {
    for (const { path, to } of entry.patch) {
      const id = targetOf(path)
      if (!path.endsWith('.$item') || !id || !isId(id)) continue
      if (to === null) creators.delete(id)
      else creators.set(id, entry.actor)
    }
  }
  return creators
}

/** One item, `title` or framing field an agent wrote since the last `done`, with the latest agent entry on it. */
export type AgentChange = { target: Target; actor: Actor; v: number } & (
  { what: 'created' } | { what: 'changed'; fields: Field[] } | { what: 'deleted'; text: string }
)

type Row = { actor: Actor; v: number; fields: Set<Field>; created: boolean; deleted: string | null }

/**
 * What agents did since the user's last `done`, one row per target in the order of its latest agent write. Before
 * the first `done` the whole subject is new, so the list is empty. A position carries no meaning, so a move alone is
 * no change; the user's own writes are not listed, nor an item the user deleted or one created and deleted since.
 * `deleted` carries the item's text, which the subject no longer holds. Docs/format.md, "Rounds and the report".
 */
export function agentChanges(log: readonly Entry[]): AgentChange[] {
  const last = log.findLastIndex(closes)
  if (last < 0) return []
  let subject = replay(log.slice(0, last + 1))
  const atDone = subject.items
  const rows = new Map<Target, Row>()
  for (const entry of log.slice(last + 1)) {
    const before = subject
    subject = applyPatch(subject, entry.patch)
    for (const { path, to } of entry.patch) {
      const target = targetOf(path)
      if (!target || POSITION.test(path)) continue
      const item = path.endsWith('.$item') && isId(target)
      const deleted = item && to === null ? (before.items[target]?.text ?? '') : null
      const row = rows.get(target)
      // The user's deletion or creation of an item drops its row; their other writes leave it as it was.
      if (entry.actor === 'user') {
        if (item) rows.delete(target)
        continue
      }
      rows.delete(target)
      if (deleted !== null && !(target in atDone)) continue
      const fields = row?.fields ?? new Set<Field>()
      const field = fieldOf(path)
      if (field) fields.add(field)
      // Created means an agent's own entry brought the item in; one the user created is changed by the agent.
      const created = (row?.created ?? false) || (item && to !== null && !(target in atDone))
      rows.set(target, { actor: entry.actor, v: entry.v, fields, created, deleted })
    }
  }
  return [...rows].map(([target, { actor, v, fields, created, deleted }]): AgentChange => {
    if (deleted !== null) return { target, what: 'deleted', text: deleted, actor, v }
    if (created) return { target, what: 'created', actor, v }
    return { target, what: 'changed', fields: [...fields], actor, v }
  })
}

/**
 * What is new, which the page marks: the items an agent created or changed since the user's last `done` and that
 * still stand, the items `agentChanges` lists but for the deleted ones.
 */
export function newSinceDone(log: readonly Entry[]): Set<Id> {
  return new Set(agentChanges(log).flatMap(({ target, what }) => (what !== 'deleted' && isId(target) ? [target] : [])))
}

/**
 * The user's entries of a round that still stand at its end. An undo or a redo of an entry that stands cancels it and
 * stands not itself; a redo of an undo that cancelled an entry brings that entry back. An undo or a redo of an entry
 * before the round stands, as any other entry.
 */
function standing(log: readonly Entry[], mine: readonly Entry[]): Entry[] {
  const stands = new Set<number>()
  // The entry of the round whose patch now applies an entry's change: itself, or the redo that brought it back.
  const appliedBy = new Map<number, number>()
  // Each undo or redo that cancelled an entry, with that entry.
  const cancelled = new Map<number, number>()
  for (const { v, ops } of mine) {
    const op = ops[0]
    if (op?.type !== 'undo' && op?.type !== 'redo') {
      stands.add(v)
      continue
    }
    const undone = log.find((entry) => entry.v === op.v)?.ops[0]
    const original = op.type === 'undo' ? op.v : undone?.type === 'undo' ? undone.v : op.v
    const target = op.type === 'undo' ? (appliedBy.get(op.v) ?? op.v) : op.v
    const back = op.type === 'redo' ? cancelled.get(op.v) : undefined
    if (stands.delete(target)) {
      cancelled.set(v, target)
      appliedBy.delete(original)
    } else if (back !== undefined) {
      stands.add(back)
      appliedBy.set(original, back)
    } else {
      stands.add(v)
      if (op.type === 'redo') appliedBy.set(original, v)
    }
  }
  return mine.filter(({ v }) => stands.has(v))
}

/** What the user did in the round that ends at the `done` entry `round`: docs/format.md, "Rounds and the report". */
export function report(log: readonly Entry[], round: number): ReportAnswer {
  const end = log.find((entry) => entry.v === round)
  if (!end || !closes(end)) return { ok: false, error: 'not-a-round', detail: { round } }
  const start = log.findLast((entry) => entry.v < round && closes(entry))?.v ?? 0
  const mine = standing(
    log,
    log.filter((entry) => entry.v > start && entry.v < round && entry.actor === 'user'),
  )
  // A write to a field of an item whose `$item` the user wrote in the round is a write to that `$item`.
  const whole = new Set(
    mine
      .flatMap((entry) => entry.patch.filter(({ path }) => path.endsWith('.$item')))
      .map(({ path }) => targetOf(path)),
  )
  const keyOf = (path: Path): Path => {
    const target = targetOf(path)
    return target && !isTop(target) && whole.has(target) ? `${target}.$item` : path
  }
  const found = new Map<Path, Json>()
  const left = new Map<Path, Json>()
  const removed: Removal[] = []
  let subject = empty()
  let atEnd = subject
  for (const entry of log) {
    const before = subject
    subject = applyPatch(subject, entry.patch)
    if (entry.v === round) atEnd = subject
    if (!mine.includes(entry)) continue
    for (const { path } of entry.patch) {
      const key = keyOf(path)
      // A position carries no meaning: a move or a resize is no change.
      if (POSITION.test(key)) continue
      if (!found.has(key)) found.set(key, read(before, key))
      left.set(key, read(subject, key))
    }
    // A delete's patch lists each deleted item, then what its cascade took; an undo or a redo has no cascade.
    const deletes = new Set(entry.ops.flatMap((op) => (op.type === 'delete' ? [op.id] : [])))
    for (const { path, to } of entry.patch) {
      const id = targetOf(path)
      if (!path.endsWith('.$item') || to !== null || !id || !isId(id)) continue
      if (deletes.size === 0 || deletes.has(id)) removed.push({ id, cascade: [] })
      else removed.at(-1)?.cascade.push(id)
    }
  }
  const changes = [...found.entries()].flatMap(([path, first]): Written[] => {
    const last = left.get(path) ?? null
    if (path.endsWith('.$item') && first === null && last === null) return []
    const now = read(subject, path)
    return [same(now, last) ? { path, found: first, left: last } : { path, found: first, left: last, now }]
  })
  // From the user's own `.chosen` writes, before they fold into a `$item`, so a fork created and decided counts.
  const decided = new Set(
    mine.flatMap((entry) => entry.patch.flatMap(({ path }) => (path.endsWith('.chosen') ? [targetOf(path)] : []))),
  )
  const decisions = [...decided].flatMap((fork): Decision[] => {
    const item = fork && !isTop(fork) ? atEnd.items[fork] : undefined
    if (!fork || isTop(fork) || item?.kind !== 'fork') return []
    return [{ fork, chosen: item.chosen, label: item.chosen === null ? null : item.branches[item.chosen].label }]
  })
  return { ok: true, report: { round, decisions, changes, removed } }
}
