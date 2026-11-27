import { expect, test } from 'bun:test'
import { live, onlyOutcome, progress, projection, rejected } from './graph.ts'
import { create, FILING, fork, id, note, outcome, session } from './testing.ts'

test('every fork and outcome under an open fork is live; notes and dangers are not counted', () => {
  expect<string[]>([...live(session(FILING).subject)].toSorted()).toEqual(['f1', 'f2', 'o3', 'o4', 'o5'])
})

test('deciding a fork rejects what only its other branch leads to', () => {
  const s = session(FILING)
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 1 }])
  expect<string[]>([...live(s.subject)].toSorted()).toEqual(['f1', 'o3'])
})

test('an outcome another live branch still leads to stays live', () => {
  const s = session([
    create('o3', outcome('Manual filing')),
    create('o4', outcome('API filing')),
    create('f2', fork('Does every funder have an API?', 'o4', 'o3')),
    create('f1', fork('Does the filing leave without a manual step?', 'f2', 'o3')),
  ])
  s.send('user', [{ type: 'decide', fork: id('f2'), branch: 0 }])
  expect<string[]>([...live(s.subject)].toSorted()).toEqual(['f1', 'f2', 'o3', 'o4'])
})

test('both branches of a world fork stay live', () => {
  const s = session([
    create('o1', outcome('The API opens')),
    create('o2', outcome('It stays closed')),
    create('w1', fork('Will the funder open its API?', 'o1', 'o2', { decidedBy: 'world' })),
  ])
  expect<string[]>([...live(s.subject)].toSorted()).toEqual(['o1', 'o2', 'w1'])
})

test('a note or a danger falls with the box it is attached to', () => {
  const s = session(FILING, [create('n2', note('o4', 'Two funders publish an API'))])
  expect(rejected(s.subject).size).toBe(0)
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 1 }])
  expect<string[]>([...rejected(s.subject)].toSorted()).toEqual(['f2', 'n2', 'o4', 'o5'])
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
  expect<string[]>([...rejected(s.subject)].toSorted()).toEqual(['o3'])
})

test('the only outcome left is named once every other one is rejected', () => {
  const s = session(FILING)
  expect(onlyOutcome(s.subject)).toBeNull()
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
  expect(onlyOutcome(s.subject)).toBeNull()
  s.send('user', [{ type: 'decide', fork: id('f2'), branch: 1 }])
  expect<string | null>(onlyOutcome(s.subject)).toBe('o5')
})

test('progress counts the live forks the user decides, open and decided, never a world fork nor a rejected one', () => {
  const s = session([
    create('o1', outcome('The API opens')),
    create('o2', outcome('It stays closed')),
    create('w1', fork('Will the funder open its API?', 'o1', 'o2', { decidedBy: 'world' })),
    create('o3', outcome('Manual filing')),
    create('f2', fork('Do we build the connector?', 'w1', 'o3')),
    create('f1', fork('Does the filing leave without a manual step?', 'f2', 'o3')),
  ])
  expect(progress(s.subject)).toEqual({ open: 2, decided: 0 })
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
  expect(progress(s.subject)).toEqual({ open: 1, decided: 1 })
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 1 }])
  expect(progress(s.subject)).toEqual({ open: 0, decided: 1 })
})

test('the projection of a branch is what deciding it would reject, the notes and dangers on it included', () => {
  const s = session(FILING, [create('n2', note('o4', 'Two funders publish an API'))])
  expect<string[]>([...projection(s.subject, id('f1'), 1)].toSorted()).toEqual(['f2', 'n2', 'o4', 'o5'])
  expect<string[]>([...projection(s.subject, id('f2'), 0)]).toEqual(['o5'])
})

test('the projection of the other branch of a decided fork is what switching would reject', () => {
  const s = session(FILING)
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 1 }])
  expect(projection(s.subject, id('f1'), 1).size).toBe(0)
  expect<string[]>([...projection(s.subject, id('f1'), 0)]).toEqual(['o3'])
})

test('a world fork, an outcome and a missing id project nothing', () => {
  const s = session([
    create('o1', outcome('The API opens')),
    create('o2', outcome('It stays closed')),
    create('w1', fork('Will the funder open its API?', 'o1', 'o2', { decidedBy: 'world' })),
  ])
  expect(projection(s.subject, id('w1'), 0).size).toBe(0)
  expect(projection(s.subject, id('o1'), 0).size).toBe(0)
  expect(projection(s.subject, id('f9'), 0).size).toBe(0)
})
