import { forksOf, live, projection } from './graph.ts'
import type { BranchIndex, Fork, Id, Subject } from './model.ts'
import { changesNothing } from './reduce.ts'

export type Ranked = { fork: Id; irreversible: boolean; rejects: number }

/** Left to right on the canvas, an unplaced fork after every placed one. */
function leftToRight(a: Fork, b: Fork): number {
  if (a.at === null || b.at === null) return Number(a.at === null) - Number(b.at === null)
  return a.at.x - b.at.x
}

/**
 * The open live forks the user decides, those that change nothing aside: irreversible first, then the fork that
 * rejects the most outcomes whichever branch is picked, then left to right on the canvas.
 */
export function ranking(subject: Subject): Ranked[] {
  const now = live(subject)
  const flagged = changesNothing(subject)
  const outcomes = (fork: Id, branch: BranchIndex) =>
    [...projection(subject, fork, branch)].filter((id) => subject.items[id]?.kind === 'outcome').length
  // `toSorted` is stable: forks tied on every criterion keep the order of `items`.
  return forksOf(subject)
    .filter(([id, fork]) => now.has(id) && fork.decidedBy === 'user' && fork.chosen === null && !flagged.has(id))
    .map(([id, fork]) => ({
      fork,
      ranked: { fork: id, irreversible: fork.irreversible, rejects: Math.min(outcomes(id, 0), outcomes(id, 1)) },
    }))
    .toSorted(
      (a, b) =>
        Number(b.fork.irreversible) - Number(a.fork.irreversible) ||
        b.ranked.rejects - a.ranked.rejects ||
        leftToRight(a.fork, b.fork),
    )
    .map(({ ranked }) => ranked)
}
