import { attached, forksOf, live, reach } from './graph.ts'
import type { Fork, Id, Op, Subject } from './model.ts'
import { applyOps } from './operations.ts'

/**
 * The operations that put `to` in the place of `from`: every branch that led to `from` leads to `to`, its notes and
 * dangers hang on `to`, and `from` is deleted. `to` is `null` when nothing takes its place: branches lead nowhere,
 * notes and dangers hang on nothing.
 */
export function replace(subject: Subject, from: Id, to: Id | null): Op[] {
  const branches = forksOf(subject)
    .filter(([fork]) => fork !== from)
    .flatMap(([fork, item]) =>
      ([0, 1] as const)
        .filter((branch) => item.branches[branch].to === from)
        .map((branch): Op => ({ type: 'connect', fork, branch, to })),
    )
  const hung = attached(subject, new Set([from])).map((id): Op => ({ type: 'set', path: `${id}.on`, value: to }))
  return [...branches, ...hung, { type: 'delete', id: from }]
}

/** The live forks the user has left open and an agent recommends a branch of. */
const advised = (subject: Subject): [Id, Fork][] => {
  const found = live(subject)
  return forksOf(subject).filter(
    ([id, fork]) => found.has(id) && fork.decidedBy === 'user' && fork.chosen === null && fork.recommended !== null,
  )
}

/**
 * The decisions that follow every open recommendation, from the top down, so none decides a fork another rejects; and
 * the irreversible forks with a recommendation, which the user decides one by one.
 */
export function followRecommendations(subject: Subject): { ops: Op[]; left: Id[] } {
  const ops: Op[] = []
  let now = subject
  for (;;) {
    const open = advised(now)
    const free = open.filter(([, fork]) => !fork.irreversible)
    const first = free.find(([id]) => !free.some(([other]) => other !== id && reach(now, other).has(id)))
    if (!first || first[1].recommended === null) return { ops, left: open.map(([id]) => id) }
    const op: Op = { type: 'decide', fork: first[0], branch: first[1].recommended }
    const applied = applyOps(now, [op])
    if ('reason' in applied) return { ops, left: [] }
    ops.push(op)
    now = applied.subject
  }
}
