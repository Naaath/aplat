import { isId, type BranchIndex, type Fork, type Id, type Item, type Subject } from './model.ts'

export function itemsOf(subject: Subject): [Id, Item][] {
  return Object.entries(subject.items).flatMap(([id, item]): [Id, Item][] => (isId(id) ? [[id, item]] : []))
}

export function forksOf(subject: Subject): [Id, Fork][] {
  return itemsOf(subject).filter((entry): entry is [Id, Fork] => entry[1].kind === 'fork')
}

/** The items a fork's branches lead to. */
export function targets(item: Item | undefined): Id[] {
  return item?.kind === 'fork' ? item.branches.flatMap((branch) => (branch.to === null ? [] : [branch.to])) : []
}

/** Every fork with a branch to one of `ids`. */
export function parents(subject: Subject, ids: ReadonlySet<Id>): Id[] {
  return forksOf(subject)
    .filter(([, fork]) => targets(fork).some((to) => ids.has(to)))
    .map(([id]) => id)
}

/** Every item reachable from `from` through branches, `from` included. */
export function reach(subject: Subject, from: Id): Set<Id> {
  const found = new Set([from])
  for (const id of found) targets(subject.items[id]).forEach((to) => found.add(to))
  return found
}

/** What deleting `id` removes: the item and every note and danger attached to it, or to anything removed with it. */
export function cascade(subject: Subject, id: Id): Set<Id> {
  const removed = new Set([id])
  for (const one of removed) attached(subject, new Set([one])).forEach((next) => removed.add(next))
  return removed
}

/** The notes and dangers attached to one of `ids`. */
export function attached(subject: Subject, ids: ReadonlySet<Id>): Id[] {
  return itemsOf(subject)
    .filter(([, item]) => (item.kind === 'note' || item.kind === 'danger') && item.on !== null && ids.has(item.on))
    .map(([id]) => id)
}

/** The notes and dangers attached to one of `ids`, transitively (notes on notes included). */
export function attachedAll(subject: Subject, ids: ReadonlySet<Id>): Id[] {
  const seen = new Set(ids)
  const found: Id[] = []
  let added = true
  while (added) {
    added = false
    for (const [id, item] of itemsOf(subject)) {
      if ((item.kind === 'note' || item.kind === 'danger') && item.on !== null && seen.has(item.on) && !seen.has(id)) {
        seen.add(id)
        found.push(id)
        added = true
      }
    }
  }
  return found
}

/** The top: every fork or outcome no branch leads to. */
export function top(subject: Subject): Id[] {
  const led = new Set(itemsOf(subject).flatMap(([, item]) => targets(item)))
  return itemsOf(subject)
    .filter(([id, item]) => (item.kind === 'fork' || item.kind === 'outcome') && !led.has(id))
    .map(([id]) => id)
}

/**
 * The forks and outcomes reachable from the top through branches still in play: both branches of a world fork
 * or an open fork, the chosen branch of a decided one.
 */
export function live(subject: Subject): Set<Id> {
  const found = new Set<Id>()
  const visit = (id: Id) => {
    const item = subject.items[id]
    if (found.has(id) || !item) return
    found.add(id)
    if (item.kind !== 'fork') return
    const open = item.decidedBy === 'world' || item.chosen === null
    item.branches.forEach((branch, index) => {
      if (branch.to !== null && (open || item.chosen === index)) visit(branch.to)
    })
  }
  top(subject).forEach(visit)
  return found
}

/** What is no longer live: every fork and outcome off the live paths, and every note and danger attached to one. */
export function rejected(subject: Subject): Set<Id> {
  const found = live(subject)
  const off = itemsOf(subject)
    .filter(([id, item]) => (item.kind === 'fork' || item.kind === 'outcome') && !found.has(id))
    .map(([id]) => id)
  return new Set([...off, ...attached(subject, new Set(off))])
}

/**
 * What deciding `fork` for `branch` would reject that is not rejected now: forks, outcomes, and the notes and dangers
 * on them. Empty for a world fork, for the branch already chosen, or for an id that is no fork.
 */
export function projection(subject: Subject, fork: Id, branch: BranchIndex): Set<Id> {
  const item = subject.items[fork]
  if (item?.kind !== 'fork' || item.decidedBy === 'world' || item.chosen === branch) return new Set()
  const now = rejected(subject)
  const decided = rejected({ ...subject, items: { ...subject.items, [fork]: { ...item, chosen: branch } } })
  return new Set([...decided].filter((id) => !now.has(id)))
}

/** The one outcome still live once every other is rejected; `null` while several are, or none. */
export function onlyOutcome(subject: Subject): Id | null {
  const outcomes = [...live(subject)].filter((id) => subject.items[id]?.kind === 'outcome')
  return outcomes.length === 1 ? (outcomes[0] ?? null) : null
}

/** The live forks the user decides: how many are still open, how many are decided. */
export function progress(subject: Subject): { open: number; decided: number } {
  const forks = [...live(subject)].flatMap((id) => {
    const item = subject.items[id]
    return item?.kind === 'fork' && item.decidedBy === 'user' ? [item] : []
  })
  const open = forks.filter((fork) => fork.chosen === null).length
  return { open, decided: forks.length - open }
}
