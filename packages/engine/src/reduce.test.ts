import { expect, test } from 'bun:test'
import { changesNothing } from './reduce.ts'
import { create, fork, id, outcome, session } from './testing.ts'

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
