import { expect, test } from 'bun:test'
import { ranking } from './ranking.ts'
import { create, fork, id, outcome, session } from './testing.ts'

test('the fork that rejects the most outcomes whichever branch is picked comes first', () => {
  const s = session([
    create('o1', outcome('API filing')),
    create('o2', outcome('Batch filing')),
    create('o3', outcome('Manual filing')),
    create('o4', outcome('Courier')),
    create('f3', fork('Is the API stable?', 'o1', 'o2')),
    create('f2', fork('Does the funder accept paper?', 'o3', 'o4')),
    create('f1', fork('Does the filing leave without a manual step?', 'f3', 'f2')),
  ])
  expect(ranking(s.subject)).toEqual([
    { fork: id('f1'), irreversible: false, rejects: 2 },
    { fork: id('f3'), irreversible: false, rejects: 1 },
    { fork: id('f2'), irreversible: false, rejects: 1 },
  ])
})

test('a fork counts the outcomes its kinder branch rejects', () => {
  const s = session([
    create('o1', outcome('API filing')),
    create('o2', outcome('Manual filing')),
    create('o3', outcome('Courier')),
    create('f2', fork('Does the funder accept paper?', 'o2', 'o3')),
    create('f1', fork('Is the API stable?', 'o1', 'f2')),
  ])
  expect(ranking(s.subject)).toEqual([
    { fork: id('f2'), irreversible: false, rejects: 1 },
    { fork: id('f1'), irreversible: false, rejects: 1 },
  ])
})

test('higher pruning leverage comes first, and reversible forks precede irreversible ones on ties', () => {
  const s = session([
    create('o1', outcome('API filing')),
    create('o2', outcome('Batch filing')),
    create('o3', outcome('Manual filing')),
    create('o4', outcome('Courier')),
    create('f3', fork('Does the funder accept paper?', 'o3', 'o4')),
    create('f2', fork('Do we sign the funder contract?', 'o1', 'o2', { irreversible: true })),
    create('f1', fork('Does the filing leave without a manual step?', 'f2', 'f3')),
  ])
  expect(ranking(s.subject)).toEqual([
    { fork: id('f1'), irreversible: false, rejects: 2 },
    { fork: id('f3'), irreversible: false, rejects: 1 },
    { fork: id('f2'), irreversible: true, rejects: 1 },
  ])
})

test('ties go left to right on the canvas, an unplaced fork last', () => {
  const s = session([
    create('o1', outcome('API filing')),
    create('o2', outcome('Batch filing')),
    create('o3', outcome('Manual filing')),
    create('o4', outcome('Courier')),
    create('o5', outcome('Fax')),
    create('o6', outcome('Email')),
    create('f1', fork('Is the API stable?', 'o1', 'o2')),
    create('f2', fork('Does the funder accept paper?', 'o3', 'o4', { at: { x: 300, y: 0 } })),
    create('f3', fork('Do we print?', 'o5', 'o6', { at: { x: 100, y: 0 } })),
  ])
  expect(ranking(s.subject).map((ranked) => ranked.fork)).toEqual([id('f3'), id('f2'), id('f1')])
})

test('world, decided, rejected and changes-nothing forks are left out', () => {
  const s = session([
    create('o1', outcome('API filing')),
    create('o2', outcome('Batch filing')),
    create('o3', outcome('Manual filing')),
    create('w1', fork('Will the funder open its API?', 'o1', 'o2', { decidedBy: 'world' })),
    create('f4', fork('Is the portal up?', 'o3', 'o3')),
    create('f3', fork('Do we print?', 'o1', 'o3')),
    create('f2', fork('Does the funder accept paper?', 'f3', 'w1')),
    create('f1', fork('Does the filing leave without a manual step?', 'f2', 'f4')),
  ])
  expect<string[]>(
    ranking(s.subject)
      .map((ranked) => ranked.fork)
      .toSorted(),
  ).toEqual(['f1', 'f2', 'f3'])
  s.send('user', [
    { type: 'decide', fork: id('f1'), branch: 0 },
    { type: 'decide', fork: id('f2'), branch: 1 },
  ])
  expect(ranking(s.subject)).toEqual([])
})
