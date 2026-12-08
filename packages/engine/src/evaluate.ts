import { conflict, decidedAmong, isPosition, revertConflict, targetOf, type Conflict } from './conflicts.ts'
import { broken, type Broken } from './invariants.ts'
import {
  isId,
  type Actor,
  type Change,
  type Entry,
  type Id,
  type Path,
  type Request,
  type Revert,
  type Subject,
} from './model.ts'
import { applyOps, type OpProblem } from './operations.ts'
import { applyPatch, read, replay, same } from './patch.ts'
import { inverse, isRevert, revert, stacks } from './undo.ts'
import { warnings, type Warning } from './warnings.ts'

export type Invalid = { reason: 'base-ahead' } | { reason: 'unchanged' } | { reason: OpProblem; op: number } | Broken
export type Forbidden = { reason: 'user-only'; op: number } | { reason: 'decided'; fork: Id }

export type Refusal =
  | { ok: false; error: 'invalid'; detail: Invalid }
  | { ok: false; error: 'forbidden'; detail: Forbidden }
  | { ok: false; error: 'conflict'; detail: Conflict }
  | { ok: false; error: 'not-on-stack' | 'nothing-to-undo'; detail: { v: number } }
  | { ok: false; error: 'cannot-undo'; detail: Broken }
export type ErrorCode = Refusal['error']
export type Evaluation = { ok: true; patch: Change[]; kept: Path[]; warnings: Warning[] } | Refusal

const USER_ONLY = new Set(['decide', 'reopen', 'done'])

// Judged on the subject before the request, so an agent may create a note there and then write its text.
// Positions (`at`, `size`) are exempt (#8 tidy), while moving an existing note/danger into a decided context via `.on`
// is forbidden (#83).
function frozen(subject: Subject, actor: Actor, patch: readonly Change[]): Refusal | null {
  if (actor === 'user') return null
  const touched = new Set<string>()
  for (const { path, to } of patch) {
    if (isPosition(path)) continue
    const target = targetOf(path)
    if (target !== null) touched.add(target)
    if (path.endsWith('.on') && typeof to === 'string' && isId(to)) touched.add(to)
  }
  const fork = decidedAmong(subject, touched)
  return fork ? { ok: false, error: 'forbidden', detail: { reason: 'decided', fork } } : null
}

/** The items a patch writes. */
const changedBy = (patch: readonly Change[]) =>
  patch.flatMap(({ path }) => {
    const target = targetOf(path)
    return target && isId(target) ? [target] : []
  })

// A path the patch does not name was not written, so the subject is as it was when every written path is.
const unchanged = (before: Subject, after: Subject, patch: readonly Change[]) =>
  patch.every(({ path }) => same(read(before, path), read(after, path)))

/**
 * Judges a request of `actor` on the subject the log gives: the patch to write, the paths an undo or a redo left
 * alone, and the structural warnings of the result, or why not. Pure: the owner stamps the entry and appends it; a
 * refusal writes nothing.
 */
export function evaluate(subject: Subject, log: readonly Entry[], actor: Actor, request: Request): Evaluation {
  const { base, ops } = request
  if (base > subject.version) return { ok: false, error: 'invalid', detail: { reason: 'base-ahead' } }
  if (isRevert(ops)) return evaluateRevert(subject, log, actor, base, ops[0])
  const userOnly = ops.findIndex((op) => USER_ONLY.has(op.type))
  if (actor !== 'user' && userOnly >= 0) {
    return { ok: false, error: 'forbidden', detail: { reason: 'user-only', op: userOnly } }
  }
  const stale = conflict(subject, log, actor, base, ops)
  if (stale) return { ok: false, error: 'conflict', detail: stale }
  const applied = applyOps(subject, ops)
  if ('reason' in applied) return { ok: false, error: 'invalid', detail: applied }
  const forbidden = frozen(subject, actor, applied.patch)
  if (forbidden) return forbidden
  const lone = ops.length === 1 && ops[0]?.type === 'done'
  if (!lone && unchanged(subject, applied.subject, applied.patch)) {
    return { ok: false, error: 'invalid', detail: { reason: 'unchanged' } }
  }
  const breach = broken(applied.subject, changedBy(applied.patch))
  if (breach) return { ok: false, error: 'invalid', detail: breach }
  return { ok: true, patch: applied.patch, kept: [], warnings: warnings(applied.subject) }
}

// "Undo and redo": conflicts are checked first, so a refused undo says who changed what before it says nothing
// would change, and the client tells the user rather than trying the next entry.
function evaluateRevert(
  subject: Subject,
  log: readonly Entry[],
  actor: Actor,
  base: number,
  { type, v }: Revert,
): Evaluation {
  const target = log[v - 1]
  if (!target || !stacks(log, actor)[type].includes(v)) return { ok: false, error: 'not-on-stack', detail: { v } }
  const { patch, kept } = revert(subject, log, actor, target)
  const back = inverse(target.patch, replay(log.slice(0, v - 1)))
  const stale = revertConflict(subject, log, actor, base, target, { inverse: back, patch })
  if (stale) return { ok: false, error: 'conflict', detail: stale }
  const forbidden = frozen(subject, actor, patch)
  if (forbidden) return forbidden
  const after = applyPatch(subject, patch)
  if (unchanged(subject, after, patch)) return { ok: false, error: 'nothing-to-undo', detail: { v } }
  const breach = broken(after, changedBy(patch))
  if (breach) return { ok: false, error: 'cannot-undo', detail: breach }
  return { ok: true, patch, kept, warnings: warnings(after) }
}
