import { forksOf, itemsOf, live, targets } from './graph.ts'
import type { BranchIndex, Fork, Id, Subject } from './model.ts'
import { changesNothing } from './reduce.ts'

export type Ranked = { fork: Id; irreversible: boolean; rejects: number }

/** Left to right on the canvas, an unplaced fork after every placed one. */
function leftToRight(a: Fork, b: Fork): number {
  if (a.at === null || b.at === null) return Number(a.at === null) - Number(b.at === null)
  return a.at.x - b.at.x
}

/**
 * How many outcomes deciding an open live fork for a branch would reject: the outcomes of `projection`, counted by
 * one walk of the live graph that leaves the other branch out. The graph is indexed once, because the ranking asks
 * for every open fork and each `projection` call walks the whole subject twice.
 */
function outcomesRejected(subject: Subject, now: Set<Id>): (id: Id, fork: Fork, branch: BranchIndex) => number {
  const ids = [...now]
  const index = new Map(ids.map((id, i) => [id, i]))
  const at = (to: Id | null) => (to === null ? undefined : index.get(to))
  // The branches `live` follows from each live box, as indexes into `ids`.
  const next = ids.map((id) => {
    const item = subject.items[id]
    if (item?.kind !== 'fork') return []
    const open = item.decidedBy === 'world' || item.chosen === null
    return item.branches.flatMap((branch, b) => {
      const to = open || item.chosen === b ? at(branch.to) : undefined
      return to === undefined ? [] : [to]
    })
  })
  const led = new Set(itemsOf(subject).flatMap(([, item]) => targets(item)))
  const tops = ids.flatMap((id, i) => (led.has(id) ? [] : [i]))
  const isOutcome = ids.map((id) => subject.items[id]?.kind === 'outcome')
  const outcomes = isOutcome.filter(Boolean).length

  return (id, fork, branch) => {
    const cut = index.get(id)
    const kept = at(fork.branches[branch].to)
    const seen = new Uint8Array(ids.length)
    for (const i of tops) seen[i] = 1
    const stack = [...tops]
    let reached = 0
    for (let i = stack.pop(); i !== undefined; i = stack.pop()) {
      if (isOutcome[i]) reached += 1
      for (const to of i === cut ? (kept === undefined ? [] : [kept]) : (next[i] ?? [])) {
        if (seen[to]) continue
        seen[to] = 1
        stack.push(to)
      }
    }
    return outcomes - reached
  }
}

/**
 * The open live forks the user decides, those that change nothing aside: highest pruning leverage (`rejects`) first,
 * then reversible before irreversible on ties (Last Responsible Moment, ADR 0002), then left to right on the canvas.
 */
export function ranking(subject: Subject): Ranked[] {
  const now = live(subject)
  const flagged = changesNothing(subject)
  const rejects = outcomesRejected(subject, now)
  // `toSorted` is stable: forks tied on every criterion keep the order of `items`.
  return forksOf(subject)
    .filter(([id, fork]) => now.has(id) && fork.decidedBy === 'user' && fork.chosen === null && !flagged.has(id))
    .map(([id, fork]) => ({
      fork,
      ranked: {
        fork: id,
        irreversible: fork.irreversible,
        rejects: Math.min(rejects(id, fork, 0), rejects(id, fork, 1)),
      },
    }))
    .toSorted(
      (a, b) =>
        b.ranked.rejects - a.ranked.rejects ||
        Number(a.fork.irreversible) - Number(b.fork.irreversible) ||
        leftToRight(a.fork, b.fork),
    )
    .map(({ ranked }) => ranked)
}
