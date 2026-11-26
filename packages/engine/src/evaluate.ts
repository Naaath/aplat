import { broken, type Broken } from './invariants.ts'
import type { Actor, Change, Request, Subject } from './model.ts'
import { applyOps, type OpProblem } from './operations.ts'
import { read, same } from './patch.ts'

export type Invalid = { reason: 'base-ahead' } | { reason: 'unchanged' } | { reason: OpProblem; op: number } | Broken
export type Forbidden = { reason: 'user-only'; op: number }

export type Refusal =
  { ok: false; error: 'invalid'; detail: Invalid } | { ok: false; error: 'forbidden'; detail: Forbidden }
export type ErrorCode = Refusal['error']
export type Evaluation = { ok: true; patch: Change[] } | Refusal

const USER_ONLY = new Set(['decide', 'reopen', 'done'])

/**
 * Judges a request of `actor` on the subject: the patch to write, or why not. Pure: the owner stamps the
 * entry and appends it; a refusal writes nothing.
 */
export function evaluate(subject: Subject, actor: Actor, request: Request): Evaluation {
  if (request.base > subject.version) return { ok: false, error: 'invalid', detail: { reason: 'base-ahead' } }
  const userOnly = request.ops.findIndex((op) => USER_ONLY.has(op.type))
  if (actor !== 'user' && userOnly >= 0) {
    return { ok: false, error: 'forbidden', detail: { reason: 'user-only', op: userOnly } }
  }
  const applied = applyOps(subject, request.ops)
  if ('reason' in applied) return { ok: false, error: 'invalid', detail: applied }
  // A path the patch does not name was not written, so the subject is as it was when every written path is.
  const lone = request.ops.length === 1 && request.ops[0]?.type === 'done'
  if (!lone && applied.patch.every(({ path }) => same(read(subject, path), read(applied.subject, path)))) {
    return { ok: false, error: 'invalid', detail: { reason: 'unchanged' } }
  }
  const breach = broken(applied.subject)
  if (breach) return { ok: false, error: 'invalid', detail: breach }
  return { ok: true, patch: applied.patch }
}
