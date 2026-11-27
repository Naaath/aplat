import { expect, test } from 'bun:test'
import type { InvariantName } from './invariants.ts'
import { create, FILING, fork, id, note, path, session } from './testing.ts'

const refused = (reason: InvariantName, item: string) =>
  ({ ok: false, error: 'invalid', detail: { reason, item: id(item) } }) as const

test('no-dangling: refuses a branch to an item that does not exist', () => {
  const s = session(FILING)
  expect(s.send('agent:a', [{ type: 'connect', fork: id('f2'), branch: 0, to: id('o9') }])).toEqual(
    refused('no-dangling', 'f2'),
  )
})

test('no-dangling: refuses a branch to a note, which ends no path', () => {
  const s = session(FILING)
  expect(s.send('agent:a', [{ type: 'connect', fork: id('f2'), branch: 0, to: id('n1') }])).toEqual(
    refused('no-dangling', 'f2'),
  )
})

test('no-dangling: refuses a note attached to an item that does not exist', () => {
  const s = session(FILING)
  expect(s.send('agent:a', [create('n2', note('o9', 'Source: a call'))])).toEqual(refused('no-dangling', 'n2'))
})

test('no-cycle: refuses a branch back to a fork above, naming a fork on the cycle', () => {
  const s = session(FILING)
  expect(s.send('agent:a', [{ type: 'connect', fork: id('f2'), branch: 1, to: id('f1') }])).toEqual(
    refused('no-cycle', 'f2'),
  )
})

test('no-cycle: names the fork whose branch the request pointed back, whichever fork was created first', () => {
  const s = session([
    create('f1', fork('Do we host in France?', null, null)),
    create('f2', fork('Is the provider certified?', null, null)),
    { type: 'connect', fork: id('f1'), branch: 0, to: id('f2') },
  ])
  expect(s.send('user', [{ type: 'connect', fork: id('f2'), branch: 1, to: id('f1') }])).toEqual(
    refused('no-cycle', 'f2'),
  )
})

test('no-cycle: refuses a fork that leads to itself', () => {
  const s = session(FILING)
  expect(s.send('agent:a', [{ type: 'connect', fork: id('f2'), branch: 0, to: id('f2') }])).toEqual(
    refused('no-cycle', 'f2'),
  )
})

test('world-undecided: refuses a decision on a world fork', () => {
  const s = session([create('w1', fork('Will the funder open its API?', null, null, { decidedBy: 'world' }))])
  expect(s.send('user', [{ type: 'decide', fork: id('w1'), branch: 0 }])).toEqual(refused('world-undecided', 'w1'))
})

test('world-undecided: refuses a recommendation on a world fork', () => {
  const s = session([create('w1', fork('Will the funder open its API?', null, null, { decidedBy: 'world' }))])
  expect(s.send('agent:a', [{ type: 'set', path: path('w1.recommended'), value: 0 }])).toEqual(
    refused('world-undecided', 'w1'),
  )
})

test('world-undecided: refuses turning a decided fork into a world fork', () => {
  const s = session(FILING)
  s.send('user', [{ type: 'decide', fork: id('f2'), branch: 0 }])
  expect(s.send('user', [{ type: 'set', path: path('f2.decidedBy'), value: 'world' }])).toEqual(
    refused('world-undecided', 'f2'),
  )
})

test('premortem: refuses deciding an irreversible fork without a premortem', () => {
  const s = session(FILING, [{ type: 'set', path: path('f1.irreversible'), value: true }])
  expect(s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])).toEqual(refused('premortem', 'f1'))
})

test('premortem: a blank premortem is none', () => {
  const s = session(FILING, [
    { type: 'set', path: path('f1.irreversible'), value: true },
    { type: 'set', path: path('f1.premortem'), value: '  \n ' },
  ])
  expect(s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])).toEqual(refused('premortem', 'f1'))
})

test('premortem: refuses making a decided fork irreversible in the same request, premortem still empty', () => {
  const s = session(FILING)
  expect(
    s.send('user', [
      { type: 'decide', fork: id('f1'), branch: 0 },
      { type: 'set', path: path('f1.irreversible'), value: true },
    ]),
  ).toEqual(refused('premortem', 'f1'))
})

test('invariants are judged after the last operation, so a request may pass through a broken state', () => {
  const s = session(FILING, [{ type: 'set', path: path('f1.irreversible'), value: true }])
  expect(
    s.send('user', [
      { type: 'decide', fork: id('f1'), branch: 0 },
      { type: 'set', path: path('f1.premortem'), value: 'Six months on, files left incomplete.' },
    ]).ok,
  ).toBe(true)
})
