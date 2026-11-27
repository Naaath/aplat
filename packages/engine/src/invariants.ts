import { forksOf, itemsOf, targets } from './graph.ts'
import type { Fork, Id, Subject } from './model.ts'

/** The invariants of docs/format.md. `two-branches` is the type `Fork['branches']`, so no subject can break it. */
export type InvariantName = 'no-dangling' | 'no-cycle' | 'world-undecided' | 'premortem'

export type Broken = { reason: InvariantName; item: Id }

/** Whether a fork has a pre-mortem worth the name: blank text is none. */
export const hasPremortem = (fork: Fork): boolean => (fork.premortem ?? '').trim() !== ''

function dangling(subject: Subject): Id | undefined {
  const leadsTo = (id: Id) => ['fork', 'outcome'].includes(subject.items[id]?.kind ?? '')
  return itemsOf(subject).find(([, item]) => {
    if (item.kind === 'fork') return !targets(item).every(leadsTo)
    return (item.kind === 'note' || item.kind === 'danger') && item.on !== null && !subject.items[item.on]
  })?.[0]
}

// Depth-first: a fork met again while still on the path closes a cycle, and is the one named. The walk starts from the
// forks the request changed: a loop it closes runs through one of them, and that fork is named, the one the user
// pointed back.
function cycle(subject: Subject, changed: readonly Id[]): Id | undefined {
  const done = new Set<Id>()
  const onPath = new Set<Id>()
  const closing = (id: Id): Id | undefined => {
    if (onPath.has(id)) return id
    if (done.has(id)) return undefined
    onPath.add(id)
    let found: Id | undefined
    for (const to of targets(subject.items[id])) found ??= closing(to)
    onPath.delete(id)
    done.add(id)
    return found
  }
  let found: Id | undefined
  for (const id of [...changed, ...forksOf(subject).map(([fork]) => fork)]) found ??= closing(id)
  return found
}

const CHECKS: [InvariantName, (subject: Subject, changed: readonly Id[]) => Id | undefined][] = [
  ['no-dangling', dangling],
  ['no-cycle', cycle],
  [
    'world-undecided',
    (subject) =>
      forksOf(subject).find(
        ([, fork]) => fork.decidedBy === 'world' && (fork.chosen !== null || fork.recommended !== null),
      )?.[0],
  ],
  [
    'premortem',
    (subject) =>
      forksOf(subject).find(([, fork]) => fork.irreversible && fork.chosen !== null && !hasPremortem(fork))?.[0],
  ],
]

/**
 * The first invariant the subject breaks, in the order of docs/format.md, with an item that breaks it; `changed`, the
 * items the request changed, is where a loop is looked for first.
 */
export function broken(subject: Subject, changed: readonly Id[] = []): Broken | null {
  for (const [reason, find] of CHECKS) {
    const item = find(subject, changed)
    if (item) return { reason, item }
  }
  return null
}
