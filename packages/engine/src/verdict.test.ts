import { expect, test } from 'bun:test'
import { changesNothing } from './reduce.ts'
import { create, danger, fork, id, outcome, session } from './testing.ts'
import { verdict } from './verdict.ts'

const SUBJECT = [
  create('o1', outcome('The API opens')),
  create('o2', outcome('It stays closed')),
  create('w1', fork('Will the funder open its API?', 'o1', 'o2', { decidedBy: 'world' })),
  create('o3', outcome('Manual filing')),
  create('f2', fork('Do we build the connector?', 'w1', 'o3')),
  create('o4', outcome('Courier')),
  create('f1', fork('Does the filing leave without a manual step?', 'f2', 'o4')),
  create('d1', danger('w1', 'The funder may change its API')),
  create('d2', danger('o4', 'A courier can lose the filing')),
]

test('the verdict waits while a live fork the user decides is open', () => {
  const s = session(SUBJECT)
  expect(verdict(s.subject)).toBeNull()
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
  expect(verdict(s.subject)).toBeNull()
})

test('once every live user fork is decided, the verdict names what was decided, the world, the outcomes and the dangers', () => {
  const s = session(SUBJECT)
  s.send('user', [
    { type: 'decide', fork: id('f1'), branch: 0 },
    { type: 'decide', fork: id('f2'), branch: 0 },
  ])
  expect(verdict(s.subject)).toEqual({
    decided: [id('f2'), id('f1')],
    world: [id('w1')],
    outcomes: [id('o1'), id('o2')],
    dangers: [id('d1')],
  })
})

test('a subject with no fork the user decides has no verdict', () => {
  const s = session(SUBJECT.slice(0, 3))
  expect(verdict(s.subject)).toBeNull()
})

test('an open fork that changes nothing still holds the verdict back', () => {
  const s = session([
    ...SUBJECT,
    create('f3', fork('Do we print a copy?', 'o3', 'o3')),
    { type: 'connect', fork: id('f2'), branch: 1, to: id('f3') },
  ])
  s.send('user', [
    { type: 'decide', fork: id('f1'), branch: 0 },
    { type: 'decide', fork: id('f2'), branch: 1 },
  ])
  expect(changesNothing(s.subject)).toEqual(new Set([id('f3')]))
  expect(verdict(s.subject)).toBeNull()
})
