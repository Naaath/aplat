import { forksOf, itemsOf, live } from './graph.ts'
import type { BranchIndex, Fork, Id, Outcome, Subject } from './model.ts'

const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * The live forks whose two branches lead to equivalent subgraphs (Bryant, 1986): a bottom-up signature per box,
 * hash-consed, with the reduction rule. What a branch leads to includes the dangers on its boxes, not the notes, and
 * a decided user fork is its chosen branch, so the flag follows the decisions.
 */
export function changesNothing(subject: Subject): Set<Id> {
  // Each signature is a small integer: string keys of nested signatures would grow exponentially on a shared DAG.
  const codes = new Map<string, number>()
  const code = (key: unknown[]) => {
    const text = JSON.stringify(key)
    const known = codes.get(text)
    if (known !== undefined) return known
    codes.set(text, codes.size)
    return codes.size - 1
  }
  const dangers = new Map<Id, string[]>()
  for (const [, item] of itemsOf(subject)) {
    if (item.kind !== 'danger' || item.on === null) continue
    dangers.set(item.on, [...(dangers.get(item.on) ?? []), norm(item.text)])
  }
  const memo = new Map<Id, number>()

  // An empty branch, or one to a box that is no fork or outcome, gets a signature of its own: an unfinished fork
  // never changes nothing.
  const branch = (id: Id, fork: Fork, index: BranchIndex): number => {
    const to = fork.branches[index].to
    const target = to === null ? undefined : subject.items[to]
    return to !== null && (target?.kind === 'fork' || target?.kind === 'outcome')
      ? signature(to, target)
      : code(['to', id, index])
  }
  // A box keeps its own dangers in its signature, even when it reduces to what it leads to.
  const signature = (id: Id, item: Fork | Outcome): number => {
    const known = memo.get(id)
    if (known !== undefined) return known
    const bare = item.kind === 'fork' ? reduced(id, item) : code(['o', norm(item.text)])
    const own = dangers.get(id)?.toSorted()
    const found = own ? code(['d', bare, own]) : bare
    memo.set(id, found)
    return found
  }
  // A decided user fork is its chosen branch (Bryant's restriction), and a fork whose two branches are equal is what
  // they lead to (the reduction rule).
  const reduced = (id: Id, fork: Fork): number => {
    if (fork.decidedBy === 'user' && fork.chosen !== null) return branch(id, fork, fork.chosen)
    const [yes, no] = [branch(id, fork, 0), branch(id, fork, 1)]
    return yes === no ? yes : code(['f', fork.decidedBy, norm(fork.text), yes, no])
  }

  const now = live(subject)
  return new Set(
    forksOf(subject)
      .filter(([id, fork]) => now.has(id) && branch(id, fork, 0) === branch(id, fork, 1))
      .map(([id]) => id),
  )
}
