// Ids for the boxes the user creates. Pure.
import { parseId, type Id, type Item, type Subject } from '@aplat/engine'

const PREFIX: Record<Item['kind'], string> = { fork: 'f', outcome: 'o', note: 'n', danger: 'd', frame: 'fr' }

/**
 * A new id for a box of `kind`: its kind's letters, then one more than the highest number any id holds; `nth` past
 * that when one request creates several boxes.
 */
export function freshId(subject: Subject, kind: Item['kind'], nth = 0): Id {
  const numbers = Object.keys(subject.items).map((id) => Number(/\d+$/.exec(id)?.[0] ?? 0))
  const id = parseId(`${PREFIX[kind]}${Math.max(0, ...numbers) + 1 + nth}`)
  if (!id) throw new Error(`${PREFIX[kind]} makes no item id`)
  return id
}
