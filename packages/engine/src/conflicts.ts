import { attachedAll, cascade, forksOf, parents, reach } from './graph.ts'
import {
  isId,
  isTop,
  type Actor,
  type Change,
  type Entry,
  type Id,
  type Op,
  type Path,
  type Subject,
  type Top,
} from './model.ts'
import { applyOps } from './operations.ts'
import { applyPatch, replay } from './patch.ts'

/** What a footprint holds and a conflict names: an item, or one of the subject's own fields. */
export type Target = Id | Top

export type Conflict = { item: Target; v: number; actor: Actor }

// `title` and `framing.*` stand for themselves; any other path for its item, `$item` included.
export function targetOf(path: Path): Target | null {
  if (isTop(path)) return path
  const id = path.slice(0, path.indexOf('.'))
  return isId(id) ? id : null
}

// Positions carry no meaning, so they never cause a conflict or violate a frozen decision context (#8).
export const isPosition = (path: Path) => /\.(at|size)$/.test(path)

/** The items an operation's meaning depends on, on one subject: docs/format.md, "Conflicts". */
function footprint(subject: Subject, op: Op): Target[] {
  const exists = (id: string | null): id is Id => id !== null && isId(id) && id in subject.items
  const up = (ids: Id[]) => [...ids, ...parents(subject, new Set(ids))]
  switch (op.type) {
    case 'create':
      return op.item.kind === 'note' || op.item.kind === 'danger' ? [op.item.on].filter(exists) : []
    case 'delete':
      return exists(op.id) ? up([...cascade(subject, op.id)]) : []
    case 'set': {
      const target = targetOf(op.path)
      if (target === null || isTop(target)) return target === null ? [] : [target]
      if (isPosition(op.path)) return []
      const item = subject.items[target]
      if (!item) return []
      const on = item.kind === 'note' || item.kind === 'danger' ? [item.on] : []
      const moved = op.path.endsWith('.on') && typeof op.value === 'string' ? [op.value] : []
      return [...up([target]), ...[...on, ...moved].filter(exists)]
    }
    case 'connect': {
      const item = subject.items[op.fork]
      if (item?.kind !== 'fork') return []
      return [...up([op.fork]), ...[op.to, item.branches[op.branch].to].filter(exists)]
    }
    case 'decide': {
      if (!exists(op.fork)) return []
      const context = reach(subject, op.fork)
      return [...context, ...attachedAll(subject, context)]
    }
    case 'reopen':
      return [op.fork].filter(exists)
    case 'done':
      break
  }
  return []
}

// Each operation's footprint, on the subject the operations before it in the request left.
function footprints(subject: Subject, ops: readonly Op[]): Target[] {
  let now = subject
  return ops.flatMap((op) => {
    const print = footprint(now, op)
    const applied = applyOps(now, [op])
    if ('subject' in applied) now = applied.subject
    return print
  })
}

/**
 * The first entry after `base`, by another actor, that changed an item of the request's footprint, positions
 * aside. The footprint is computed on what the actor saw, the subject at `base` with its own entries since, and
 * now, so an item another actor removed since still counts.
 */
export function conflict(
  subject: Subject,
  log: readonly Entry[],
  actor: Actor,
  base: number,
  ops: readonly Op[],
  extra: readonly Target[] = [],
  then: readonly Change[] = [],
): Conflict | null {
  const since = log.slice(base)
  const others = since.filter((entry) => entry.actor !== actor)
  if (others.length === 0) return null
  const seen = since
    .filter((entry) => entry.actor === actor)
    .reduce((at, entry) => applyPatch(at, entry.patch), replay(log.slice(0, base)))
  const prints = new Set<string>([
    ...extra,
    ...footprints(applyPatch(seen, then), ops),
    ...footprints(applyPatch(subject, then), ops),
  ])
  for (const entry of others) {
    for (const change of entry.patch) {
      const item = targetOf(change.path)
      if (item !== null && prints.has(item) && !isPosition(change.path)) {
        return { item, v: entry.v, actor: entry.actor }
      }
    }
  }
  return null
}

/**
 * The two checks of an undo or a redo of `target` that writes `patch` ("Conflicts"): what it takes back, since
 * `target`; then each fork it leaves decided where it wrote `chosen` or `$item`, as a `decide` from `base`.
 */
export function revertConflict(
  subject: Subject,
  log: readonly Entry[],
  actor: Actor,
  base: number,
  target: Entry,
  { inverse, patch }: { inverse: readonly Op[]; patch: readonly Change[] },
): Conflict | null {
  const items = target.patch.flatMap(({ path }) => (isPosition(path) ? [] : (targetOf(path) ?? [])))
  const after = applyPatch(subject, patch)
  const decisions = patch.flatMap(({ path }): Op[] => {
    const [fork = '', field] = path.split('.')
    if (!isId(fork) || (field !== 'chosen' && field !== '$item')) return []
    const item = after.items[fork]
    return item?.kind === 'fork' && item.chosen !== null ? [{ type: 'decide', fork, branch: item.chosen }] : []
  })
  return (
    conflict(subject, log, actor, target.v, inverse, items) ?? conflict(subject, log, actor, base, decisions, [], patch)
  )
}

/** The first decided fork whose decision context, or a note or a danger attached to it (transitively), holds one of `ids`. */
export function decidedAmong(subject: Subject, ids: ReadonlySet<string>): Id | null {
  for (const [fork, item] of forksOf(subject)) {
    if (item.chosen === null) continue
    const context = reach(subject, fork)
    if ([...context, ...attachedAll(subject, context)].some((id) => ids.has(id))) return fork
  }
  return null
}
