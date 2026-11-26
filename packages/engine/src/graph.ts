import { isId, type Fork, type Id, type Item, type Subject } from './model.ts'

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

/** The notes and dangers attached to one of `ids`. */
export function attached(subject: Subject, ids: ReadonlySet<Id>): Id[] {
  return itemsOf(subject)
    .filter(([, item]) => (item.kind === 'note' || item.kind === 'danger') && item.on !== null && ids.has(item.on))
    .map(([id]) => id)
}

/**
 * The forks and outcomes reachable from the top through branches still in play: both branches of a world fork
 * or an open fork, the chosen branch of a decided one. The top is every fork or outcome no branch leads to.
 */
export function live(subject: Subject): Set<Id> {
  const led = new Set(itemsOf(subject).flatMap(([, item]) => targets(item)))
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
  itemsOf(subject)
    .filter(([id, item]) => (item.kind === 'fork' || item.kind === 'outcome') && !led.has(id))
    .forEach(([id]) => visit(id))
  return found
}
