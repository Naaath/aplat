import { expect, test } from 'bun:test'
import type { Op } from './model.ts'
import { create, danger, FILING, id, note, path, session } from './testing.ts'
import { warnings } from './warnings.ts'

const after = (...ops: Op[]) => warnings(session(FILING, ops).subject)
const set = (raw: string, value: string | number | boolean): Op => ({ type: 'set', path: path(raw), value })

test('the filing example has nothing to warn about', () => {
  expect(warnings(session(FILING).subject)).toEqual([])
})

test('warns of a fork whose two branches lead to the same box, and of the outcome no branch leads to any more', () => {
  expect(after({ type: 'connect', fork: id('f2'), branch: 1, to: id('o4') })).toEqual<unknown>([
    { warning: 'same-target', item: 'f2', branch: null },
    { warning: 'unreachable-outcome', item: 'o5', branch: null },
  ])
})

test('warns of an empty port', () => {
  expect(after({ type: 'connect', fork: id('f1'), branch: 1, to: null })).toEqual<unknown>([
    { warning: 'empty-port', item: 'f1', branch: 1 },
    { warning: 'unreachable-outcome', item: 'o3', branch: null },
  ])
})

test('warns of two equal labels and of an empty label, fork by fork in the order of the items', () => {
  expect(after(set('f1.branches.1.label', ''), set('f2.branches.1.label', 'Yes'))).toEqual<unknown>([
    { warning: 'duplicate-labels', item: 'f2', branch: null },
    { warning: 'empty-label', item: 'f1', branch: 1 },
  ])
})

test('two empty ports are not the same target', () => {
  expect(
    after(
      { type: 'connect', fork: id('f2'), branch: 0, to: null },
      { type: 'connect', fork: id('f2'), branch: 1, to: null },
    ),
  ).toEqual<unknown>([
    { warning: 'empty-port', item: 'f2', branch: 0 },
    { warning: 'empty-port', item: 'f2', branch: 1 },
    { warning: 'unreachable-outcome', item: 'o4', branch: null },
    { warning: 'unreachable-outcome', item: 'o5', branch: null },
  ])
})

test('labels equal but for their spaces are duplicates', () => {
  expect(after(set('f2.branches.1.label', ' Yes '))).toEqual<unknown>([
    { warning: 'duplicate-labels', item: 'f2', branch: null },
  ])
})

test('warns of a recommended branch without a note on its fork', () => {
  expect(
    after(
      set('f2.recommended', 1),
      create('d4', danger('o4', 'Each funder has its own API')),
      create('d5', danger('o5', 'A batch waits a day')),
    ),
  ).toEqual<unknown>([{ warning: 'recommended-without-note', item: 'f2', branch: 1 }])
})

test('warns of each branch of a recommended fork whose box carries no danger, the recommended one included', () => {
  expect(after(set('f1.recommended', 0))).toEqual<unknown>([
    { warning: 'recommended-without-danger', item: 'f1', branch: 0 },
    { warning: 'recommended-without-danger', item: 'f1', branch: 1 },
  ])
  expect(after(set('f1.recommended', 0), create('d3', danger('o3', 'Someone keeps filing by hand')))).toEqual<unknown>([
    { warning: 'recommended-without-danger', item: 'f1', branch: 0 },
  ])
})

test('an empty port of a recommended fork is only an empty port', () => {
  expect(
    after(set('f1.recommended', 0), create('d2', danger('f2', 'An API changes without notice')), {
      type: 'connect',
      fork: id('f1'),
      branch: 1,
      to: null,
    }),
  ).toEqual<unknown>([
    { warning: 'empty-port', item: 'f1', branch: 1 },
    { warning: 'unreachable-outcome', item: 'o3', branch: null },
  ])
})

test('warns of an irreversible fork without a danger on it', () => {
  expect(after(set('f1.irreversible', true), set('f2.irreversible', true))).toEqual<unknown>([
    { warning: 'irreversible-without-danger', item: 'f2', branch: null },
  ])
})

test('an accepted request answers the warnings of the subject it leaves', () => {
  const s = session(FILING)
  expect(s.send('agent:a', [{ type: 'connect', fork: id('f1'), branch: 1, to: null }])).toMatchObject({
    ok: true,
    warnings: [
      { warning: 'empty-port', item: 'f1', branch: 1 },
      { warning: 'unreachable-outcome', item: 'o3', branch: null },
    ],
  })
})

test('a note on an irreversible fork does not stand for a danger', () => {
  expect(after(set('f2.irreversible', true), create('n2', note('f2', 'Funder X signs by hand')))).toEqual<unknown>([
    { warning: 'irreversible-without-danger', item: 'f2', branch: null },
  ])
})
