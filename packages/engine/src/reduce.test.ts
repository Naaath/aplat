import { expect, test } from 'bun:test'
import type { Fork } from './model.ts'
import { changesNothing } from './reduce.ts'
import { create, danger, fork, id, note, outcome, session } from './testing.ts'

test('a fork whose two branches lead to the same outcome text changes nothing', () => {
  const s = session([
    create('o1', outcome('Manual filing')),
    create('o2', outcome('  manual   FILING ')),
    create('o3', outcome('API filing')),
    create('f2', fork('Does every funder have an API?', 'o1', 'o2')),
    create('f1', fork('Does the filing leave without a manual step?', 'f2', 'o3')),
  ])
  expect<string[]>([...changesNothing(s.subject)]).toEqual(['f2'])
})

test('a fork one level up changes nothing once the fork under it reduces to its outcome', () => {
  const s = session([
    create('o1', outcome('Manual filing')),
    create('f2', fork('Does every funder have an API?', 'o1', 'o1')),
    create('f1', fork('Does the filing leave without a manual step?', 'f2', 'o1')),
  ])
  expect<string[]>([...changesNothing(s.subject)].toSorted()).toEqual(['f1', 'f2'])
})

test('a world fork whose branches lead to the same thing is flagged too', () => {
  const s = session([
    create('o1', outcome('Manual filing')),
    create('w1', fork('Will the funder open its API?', 'o1', 'o1', { decidedBy: 'world' })),
  ])
  expect<string[]>([...changesNothing(s.subject)]).toEqual(['w1'])
})

test('a fork with an empty branch is never flagged, nor a rejected fork', () => {
  const s = session([
    create('o1', outcome('Manual filing')),
    create('o2', outcome('API filing')),
    create('f3', fork('Is the API stable?', null, null)),
    create('f2', fork('Does every funder have an API?', 'o1', 'o1')),
    create('f1', fork('Does the filing leave without a manual step?', 'f2', 'o2')),
  ])
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 1 }])
  expect(changesNothing(s.subject).size).toBe(0)
})

test('a danger on one branch only is a change, even on a fork that reduces', () => {
  const s = session([
    create('o1', outcome('Manual filing')),
    create('o2', outcome('manual filing')),
    create('f3', fork('Is the API stable?', 'o1', 'o2')),
    create('f2', fork('Does every funder have an API?', 'o1', 'o1')),
    create('f1', fork('Does the filing leave without a manual step?', 'f2', 'o1')),
    create('d1', danger('o2', 'A filing cannot be recalled')),
    create('d2', danger('f2', 'A filing cannot be recalled')),
  ])
  expect<string[]>([...changesNothing(s.subject)]).toEqual(['f2'])
})

test('the same danger on both branches, or a note on one, changes nothing', () => {
  const s = session([
    create('o1', outcome('Manual filing')),
    create('o2', outcome('manual filing')),
    create('f1', fork('Is the API stable?', 'o1', 'o2')),
    create('d1', danger('o1', 'A filing cannot be recalled')),
    create('d2', danger('o2', ' a filing CANNOT be recalled')),
    create('n1', note('o1', '3 schools out of 4 ask for it')),
  ])
  expect<string[]>([...changesNothing(s.subject)]).toEqual(['f1'])
})

test('a decided fork is its chosen branch: two copies decided differently differ, decided alike they do not', () => {
  const s = session([
    create('o1', outcome('Manual filing')),
    create('o2', outcome('API filing')),
    create('f2', fork('Does every funder have an API?', 'o1', 'o2')),
    create('f3', fork('Does every funder have an API?', 'o1', 'o2')),
    create('f1', fork('Does the filing leave without a manual step?', 'f2', 'f3')),
  ])
  s.send('user', [{ type: 'decide', fork: id('f2'), branch: 0 }])
  s.send('user', [{ type: 'decide', fork: id('f3'), branch: 1 }])
  expect(changesNothing(s.subject).size).toBe(0)
  s.send('user', [{ type: 'decide', fork: id('f3'), branch: 0 }])
  expect<string[]>([...changesNothing(s.subject)]).toEqual(['f1'])
})

/** f1 over f2 and f3: both ask `Does every funder have an API?` and lead to o1 or o2, but for `f3`'s changes. */
const under = (f3: Partial<Fork>, yes = 'o1', no = 'o2') =>
  session([
    create('o1', outcome('Manual filing')),
    create('o2', outcome('API filing')),
    create('f2', fork('Does every funder have an API?', 'o1', 'o2')),
    create('f3', fork('Does every funder have an API?', yes, no, f3)),
    create('f1', fork('Does the filing leave without a manual step?', 'f2', 'f3')),
  ]).subject

test('two forks alike, question, decider and branch order, are the same thing', () => {
  expect<string[]>([...changesNothing(under({}))]).toEqual(['f1'])
})

test('a user fork and a world fork over the same outcomes differ', () => {
  expect(changesNothing(under({ decidedBy: 'world' })).size).toBe(0)
})

test('two forks over the same outcomes with different questions differ', () => {
  expect(changesNothing(under({ text: 'Is the API stable?' })).size).toBe(0)
})

test('two forks over the same outcomes in swapped order differ', () => {
  expect(changesNothing(under({}, 'o2', 'o1')).size).toBe(0)
})
