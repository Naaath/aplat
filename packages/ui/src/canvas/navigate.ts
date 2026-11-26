// The arrow keys follow the branches: right into a branch, left back to the fork it came from, up and down to
// the other branch of that fork. Pure.
import type { Id, Subject } from '@aplat/engine'
import { itemsOf } from './boxes.ts'

export type Arrow = 'ArrowRight' | 'ArrowLeft' | 'ArrowUp' | 'ArrowDown'

export const isArrow = (key: string): key is Arrow =>
  key === 'ArrowRight' || key === 'ArrowLeft' || key === 'ArrowUp' || key === 'ArrowDown'

/** The fork `id` hangs from: the one the user came from if it still leads there, else the first that does. */
function parentOf(subject: Subject, id: Id, cameFrom: Id | undefined): Id | undefined {
  const item = subject.items[id]
  if (item?.kind === 'note' || item?.kind === 'danger') return item.on ?? undefined
  const leads = (fork: Id) => {
    const parent = subject.items[fork]
    return parent?.kind === 'fork' && parent.branches.some((branch) => branch.to === id)
  }
  if (cameFrom && leads(cameFrom)) return cameFrom
  return itemsOf(subject).find(([fork]) => leads(fork))?.[0]
}

/** Where an arrow key leads from box `from`, and the fork it was reached through; nothing at a dead end. */
export function step(subject: Subject, from: Id, arrow: Arrow, cameFrom?: Id): { to: Id; through?: Id } | null {
  const item = subject.items[from]
  if (arrow === 'ArrowRight') {
    if (item?.kind !== 'fork') return null
    const [yes, no] = item.branches
    const to = item.chosen === null ? (yes.to ?? no.to) : item.branches[item.chosen].to
    return to ? { to, through: from } : null
  }
  const parent = parentOf(subject, from, cameFrom)
  if (!parent) return null
  if (arrow === 'ArrowLeft') return { to: parent }
  const fork = subject.items[parent]
  if (fork?.kind !== 'fork') return null
  const to = fork.branches[arrow === 'ArrowUp' ? 0 : 1].to
  return to && to !== from ? { to, through: parent } : null
}
