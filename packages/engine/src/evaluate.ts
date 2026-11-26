import { conflict, decidedAmong, targetOf, type Conflict } from './conflicts.ts'
import { broken, type Broken } from './invariants.ts'
import type { Actor, Change, Entry, Id, Request, Subject } from './model.ts'
import { applyOps, type OpProblem } from './operations.ts'
import { read, same } from './patch.ts'
import { warnings, type Warning } from './warnings.ts'

export type Invalid = { reason: 'base-ahead' } | { reason: 'unchanged' } | { reason: OpProblem; op: number } | Broken
export type Forbidden = { reason: 'user-only'; op: number } | { reason: 'decided'; fork: Id }

export type Refusal =
  | { ok: false; error: 'invalid'; detail: Invalid }
  | { ok: false; error: 'forbidden'; detail: Forbidden }
  | { ok: false; error: 'conflict'; detail: Conflict }
export type ErrorCode = Refusal['error']
export type Evaluation = { ok: true; patch: Change[]; warnings: Warning[] } | Refusal

const USER_ONLY = new Set(['decide', 'reopen', 'done'])

/**
 * Judges a request of `actor` on the subject the log gives: the patch to write and the structural warnings of the
 * result, or why not. Pure: the owner stamps the entry and appends it; a refusal writes nothing.
 */
export function evaluate(subject: Subject, log: readonly Entry[], actor: Actor, request: Request): Evaluation {
  const { base, ops } = request
  if (base > subject.version) return { ok: false, error: 'invalid', detail: { reason: 'base-ahead' } }
  const userOnly = ops.findIndex((op) => USER_ONLY.has(op.type))
  if (actor !== 'user' && userOnly >= 0) {
    return { ok: false, error: 'forbidden', detail: { reason: 'user-only', op: userOnly } }
  }
  const stale = conflict(subject, log, actor, base, ops)
  if (stale) return { ok: false, error: 'conflict', detail: stale }
  const applied = applyOps(subject, ops)
  if ('reason' in applied) return { ok: false, error: 'invalid', detail: applied }
  // Judged on the subject before the request, so an agent may create a note there and then write its text.
  const touched = new Set(applied.patch.flatMap(({ path }) => targetOf(path) ?? []))
  const fork = actor === 'user' ? null : decidedAmong(subject, touched)
  if (fork) return { ok: false, error: 'forbidden', detail: { reason: 'decided', fork } }
  // A path the patch does not name was not written, so the subject is as it was when every written path is.
  const lone = ops.length === 1 && ops[0]?.type === 'done'
  if (!lone && applied.patch.every(({ path }) => same(read(subject, path), read(applied.subject, path)))) {
    return { ok: false, error: 'invalid', detail: { reason: 'unchanged' } }
  }
  const breach = broken(applied.subject)
  if (breach) return { ok: false, error: 'invalid', detail: breach }
  return { ok: true, patch: applied.patch, warnings: warnings(applied.subject) }
}
