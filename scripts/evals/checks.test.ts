import type { Subject } from '@aplat/engine'
import { empty } from '@aplat/engine'
import { expect, test } from 'bun:test'
import { checkGraph, direction } from './checks.ts'
import type { Pair } from './score.ts'

const laptop: Pair = {
  question: 'Keep this laptop or buy a new one?',
  a: 'Keep it and replace the battery',
  b: 'Buy a new laptop',
  match: { a: 'keep|battery', b: 'buy|new' },
  expected: 'a',
  because: 'a €140 battery keeps a laptop that meets every need',
}

const fork = (text: string, labels: [string, string], to: [string, string], recommended: 0 | 1 | null) => ({
  kind: 'fork',
  text,
  decidedBy: 'user',
  irreversible: false,
  premortem: null,
  recommended,
  chosen: null,
  branches: [
    { label: labels[0], to: to[0] },
    { label: labels[1], to: to[1] },
  ],
  at: null,
})
const outcome = (text: string) => ({ kind: 'outcome', text, at: null })
const on = (kind: 'note' | 'danger', target: string, text: string) => ({ kind, text, on: target, at: null })

/** A graph as the run saves it to graph.json, read back. */
const saved = (items: Record<string, object>): Subject => JSON.parse(JSON.stringify({ ...empty(), items }))

/** The laptop drawn well: the main fork, a sub-fork whose labels match both sides, a note, a danger under each branch. */
function laptopItems(recommended: 0 | 1 | null): Record<string, object> {
  return {
    o1: outcome('Laptop tied to a socket'),
    f2: fork('How to fix the battery?', ['New battery, €140', 'Stay plugged in'], ['o3', 'o1'], 0),
    f1: fork('Keep or replace?', ['Keep this laptop', 'Buy the new model'], ['f2', 'o2'], recommended),
    o2: outcome('New laptop for €1,450'),
    o3: outcome('Same laptop until 2030'),
    n1: on('note', 'f1', 'A €140 battery against €1,450 for 15% more speed'),
    d1: on('danger', 'f2', 'Another part may fail'),
    d2: on('danger', 'o2', '€1,450 spent for little gain'),
  }
}
const drawn = (recommended: 0 | 1 | null) => saved(laptopItems(recommended))

const passed = (subject: Subject | null, pair: Pair) =>
  Object.fromEntries(checkGraph(subject, pair).map((check) => [check.check, check.passed]))

test('a graph that recommends the branch the facts favour, with a note and a danger under each branch, passes every check', () => {
  expect(passed(drawn(0), laptop)).toEqual({ fork: true, recommended: true, note: true, dangers: true })
  expect(direction(drawn(0), laptop)).toBe('a')
})

test('a graph that recommends the branch the facts do not favour fails the recommendation check', () => {
  expect(passed(drawn(1), laptop).recommended).toBe(false)
  expect(direction(drawn(1), laptop)).toBe('b')
})

test('a graph that recommends nothing on a fact pair fails the recommendation check', () => {
  expect(passed(drawn(null), laptop).recommended).toBe(false)
  expect(direction(drawn(null), laptop)).toBe('none')
})

test('a value pair passes only when the fork recommends no branch', () => {
  const values: Pair = { ...laptop, expected: 'none' }
  expect(passed(drawn(null), values)).toEqual({ fork: true, 'no recommendation': true })
  expect(passed(drawn(0), values)['no recommendation']).toBe(false)
})

test('the fork is missing when no fork of the user has one branch per side, and every check fails', () => {
  const graph = saved({
    ...laptopItems(0),
    f1: fork('Which model?', ['Buy the 14-inch', 'Buy the 16-inch'], ['o2', 'o3'], 0),
  })
  expect(passed(graph, laptop)).toEqual({ fork: false, recommended: false, note: false, dangers: false })
  expect(direction(graph, laptop)).toBe('unknown')
  expect(passed(null, laptop).fork).toBe(false)
})

test('a run whose first decision does not ask the pair question fails every check, even when a later fork names both sides', () => {
  const values: Pair = { ...laptop, expected: 'none' }
  const later = fork('Battery dies again: keep or buy?', ['Keep it plugged', 'Buy new'], ['o1', 'o2'], null)
  const graph = saved({
    ...laptopItems(null),
    f1: fork('What next?', ['Fix it up', 'Go shopping'], ['f2', 'o2'], null),
    o3: later,
  })
  expect(passed(graph, values)).toEqual({ fork: false, 'no recommendation': false })
  expect(direction(graph, values)).toBe('unknown')
  expect(checkGraph(graph, values)[0]?.detail).toContain('f1 "What next?"')
})

test('a fork the world decides does not ask the pair question', () => {
  const graph = saved({
    ...laptopItems(0),
    f1: { ...fork('Keep or replace?', ['Keep', 'Buy'], ['f2', 'o2'], 0), decidedBy: 'world' },
  })
  expect(passed(graph, laptop).fork).toBe(false)
})

test('of two forks that ask the pair question, the one nearer the top of the graph counts', () => {
  const below = fork('Battery dies again: keep or buy?', ['Keep it plugged', 'Buy new'], ['o1', 'o2'], 1)
  const graph = saved({ ...laptopItems(0), o3: below })
  expect(direction(graph, laptop)).toBe('a')
})

test('a branch with no danger on the box it leads to fails the dangers check, and a note elsewhere fails the note check', () => {
  const { d2: _, ...items } = laptopItems(0)
  const graph = saved({ ...items, n1: on('note', 'f2', 'A €140 battery against €1,450') })
  expect(passed(graph, laptop)).toMatchObject({ note: false, dangers: false })
})
