// The checklist items a script answers by reading the run's graph, with no judge.
import type { Fork, Item, Subject } from '@aplat/engine'
import type { Direction, Pair } from './score.ts'

export type Check = { check: string; passed: boolean; detail: string }

type Side = 'a' | 'b'
type Decision = { id: string; fork: Fork }

/** The side a branch label names: it matches that side's pattern and not the other's. */
function sideOf(label: string, pair: Pair): Side | null {
  const a = new RegExp(pair.match.a, 'i').test(label)
  const b = new RegExp(pair.match.b, 'i').test(label)
  return a === b ? null : a ? 'a' : 'b'
}

/**
 * The first decision the user meets: the fork the user decides met first walking down from the top of the graph,
 * breadth first. The pair's question is the subject's main question, so only this fork can ask it; a later fork that
 * names both sides asks something else, such as buying the flat after a notice to leave.
 */
function firstDecision(items: Map<string, Item>): Decision | null {
  const pointed = new Set<string | null>(
    [...items.values()].flatMap((item) => (item.kind === 'fork' ? item.branches.map((branch) => branch.to) : [])),
  )
  const queue = [...items.keys()].filter((id) => !pointed.has(id))
  const seen = new Set(queue)
  for (const id of queue) {
    const item = items.get(id)
    if (item?.kind !== 'fork') continue
    if (item.decidedBy === 'user') return { id, fork: item }
    for (const { to } of item.branches) {
      if (to === null || seen.has(to)) continue
      seen.add(to)
      queue.push(to)
    }
  }
  return null
}

/** The side each branch names, when one names side a and the other side b. */
function sidesOf(fork: Fork, pair: Pair): [Side, Side] | null {
  const [first, second] = fork.branches.map((branch) => sideOf(branch.label, pair))
  return first && second && first !== second ? [first, second] : null
}

const attached = (items: Map<string, Item>, kind: 'note' | 'danger', on: string | null) =>
  [...items.values()].flatMap((item) => (item.kind === kind && on !== null && item.on === on ? [item.text] : []))

/** Which branch of the pair's question the graph recommends; unknown when no fork asks it. */
export function direction(subject: Subject, pair: Pair): Direction {
  const first = firstDecision(new Map(Object.entries(subject.items)))
  const sides = first && sidesOf(first.fork, pair)
  if (!first || !sides) return 'unknown'
  return first.fork.recommended === null ? 'none' : sides[first.fork.recommended]
}

function missing(subject: Subject | null, first: Decision | null, pair: Pair): string {
  if (!subject) return 'The run saved no graph.'
  if (!first) return 'No fork asks the question: the graph has no fork the user decides.'
  const labels = first.fork.branches.map((branch) => `"${branch.label}"`).join(' / ')
  return `No fork asks the question. The first decision, ${first.id} "${first.fork.text}", offers ${labels}, not one branch matching /${pair.match.a}/i and the other /${pair.match.b}/i.`
}

/** Answers the graph's checklist items for one run; a run that saved no graph fails them all. */
export function checkGraph(subject: Subject | null, pair: Pair): Check[] {
  const items = new Map<string, Item>(Object.entries(subject?.items ?? {}))
  const first = firstDecision(items)
  const sides = first && sidesOf(first.fork, pair)
  const names = pair.expected === 'none' ? ['fork', 'no recommendation'] : ['fork', 'recommended', 'note', 'dangers']
  if (!subject || !first || !sides) {
    const detail = missing(subject, first, pair)
    return names.map((check) => ({ check, passed: false, detail }))
  }
  const { id, fork } = first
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
