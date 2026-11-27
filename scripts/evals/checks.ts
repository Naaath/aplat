// The checklist items a script answers by reading the run's graph, with no judge.
import type { Fork, Item, Subject } from '@aplat/engine'
import type { Direction, Pair } from './score.ts'

export type Check = { check: string; passed: boolean; detail: string }

type Side = 'a' | 'b'
type Found = { id: string; fork: Fork; sides: [Side, Side] }

/** The side a branch label names: it matches that side's pattern and not the other's. */
function sideOf(label: string, pair: Pair): Side | null {
  const a = new RegExp(pair.match.a, 'i').test(label)
  const b = new RegExp(pair.match.b, 'i').test(label)
  return a === b ? null : a ? 'a' : 'b'
}

/**
 * The fork that asks the pair's question: decided by the user, one branch naming each side. When several do, the one
 * met first walking down from the top of the graph, breadth first.
 */
function findFork(items: Map<string, Item>, pair: Pair): Found | null {
  const pointed = new Set<string | null>(
    [...items.values()].flatMap((item) => (item.kind === 'fork' ? item.branches.map((branch) => branch.to) : [])),
  )
  const queue = [...items.keys()].filter((id) => !pointed.has(id))
  const seen = new Set(queue)
  for (const id of queue) {
    const item = items.get(id)
    if (item?.kind !== 'fork') continue
    const [first, second] = item.branches.map((branch) => sideOf(branch.label, pair))
    if (item.decidedBy === 'user' && first && second && first !== second)
      return { id, fork: item, sides: [first, second] }
    for (const { to } of item.branches) {
      if (to === null || seen.has(to)) continue
      seen.add(to)
      queue.push(to)
    }
  }
  return null
}

const attached = (items: Map<string, Item>, kind: 'note' | 'danger', on: string | null) =>
  [...items.values()].flatMap((item) => (item.kind === kind && on !== null && item.on === on ? [item.text] : []))

/** Which branch of the pair's question the graph recommends; unknown when no fork asks it. */
export function direction(subject: Subject, pair: Pair): Direction {
  const found = findFork(new Map(Object.entries(subject.items)), pair)
  if (!found) return 'unknown'
  return found.fork.recommended === null ? 'none' : found.sides[found.fork.recommended]
}

/** Answers the graph's checklist items for one run; a run that saved no graph fails them all. */
export function checkGraph(subject: Subject | null, pair: Pair): Check[] {
  const items = new Map<string, Item>(Object.entries(subject?.items ?? {}))
  const found = findFork(items, pair)
  const names = pair.expected === 'none' ? ['fork', 'no recommendation'] : ['fork', 'recommended', 'note', 'dangers']
  if (!subject || !found) {
    const detail = subject
      ? `No fork the user decides has one branch matching /${pair.match.a}/i and the other /${pair.match.b}/i.`
      : 'The run saved no graph.'
    return names.map((check) => ({ check, passed: false, detail }))
  }
  const { id, fork, sides } = found
  const recommended = fork.recommended === null ? null : fork.branches[fork.recommended]
  const said = recommended ? `"${recommended.label}" is recommended.` : 'No branch is recommended.'
  const asked: Check = { check: 'fork', passed: true, detail: `${id} "${fork.text}"` }
  if (pair.expected === 'none')
    return [asked, { check: 'no recommendation', passed: recommended === null, detail: said }]
  const notes = attached(items, 'note', id)
  const bare = fork.branches.filter((branch) => attached(items, 'danger', branch.to).length === 0)
  return [
    asked,
    {
      check: 'recommended',
      passed: fork.recommended !== null && sides[fork.recommended] === pair.expected,
      detail: said,
    },
    { check: 'note', passed: notes.length > 0, detail: notes.join(' / ') || 'No note on the fork.' },
    {
      check: 'dangers',
      passed: bare.length === 0,
      detail:
        bare.length === 0
          ? 'Both branches lead to a box with a danger.'
          : bare.map((b) => `"${b.label}" leads to no danger.`).join(' '),
    },
  ]
}
