import { forksOf, live } from './graph.ts'
import type { BranchIndex, Fork, Id, Outcome, Subject } from './model.ts'

const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * The live forks whose two branches lead to equivalent subgraphs (Bryant, 1986): a bottom-up signature per box,
 * hash-consed, with the reduction rule.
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
  const memo = new Map<Id, number>()

  // An empty branch, or one to a box that is no fork or outcome, gets a signature of its own: an unfinished fork
  // never changes nothing. `chosen` is left out, so the flag does not move as the user decides.
  const branch = (id: Id, fork: Fork, index: BranchIndex): number => {
    const to = fork.branches[index].to
    const target = to === null ? undefined : subject.items[to]
    return to !== null && (target?.kind === 'fork' || target?.kind === 'outcome')
      ? signature(to, target)
      : code(['to', id, index])
  }
  const signature = (id: Id, item: Fork | Outcome): number => {
    const known = memo.get(id)
    if (known !== undefined) return known
    const found = item.kind === 'fork' ? reduced(id, item) : code(['o', norm(item.text)])
    memo.set(id, found)
    return found
  }
  // The reduction rule: a fork whose two branches are equal is what they lead to.
  const reduced = (id: Id, fork: Fork): number => {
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
