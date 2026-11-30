import { expect, test } from 'bun:test'
import type { Op } from './model.ts'
import { followRecommendations, replace } from './reshape.ts'
import { create, FILING, fork, id, outcome, session } from './testing.ts'

test('keeping one branch puts its box in the place of the fork, with the notes and dangers of the fork', () => {
  const subject = session(FILING)
  expect(subject.send('user', replace(subject.subject, id('f1'), id('f2'))).ok).toBe(true)
  const { items } = subject.subject
  expect(items[id('f1')]).toBeUndefined()
  expect(items[id('n1')]).toMatchObject({ on: 'f2' })
  expect(items[id('d1')]).toMatchObject({ on: 'f2' })

  expect(subject.send('user', replace(subject.subject, id('f2'), null)).ok).toBe(true)
  expect(subject.subject.items[id('d1')]).toMatchObject({ on: null })
})

test('a box created in the place of another takes its branches, and one undo brings everything back', () => {
  const subject = session(FILING)
  const before = subject.subject.items
  const ops: Op[] = [create('o9', outcome('Filing settled')), ...replace(subject.subject, id('f2'), id('o9'))]
  expect(subject.send('user', ops).ok).toBe(true)
  expect(subject.subject.items[id('f1')]).toMatchObject({ branches: [{ to: 'o9' }, { to: 'o3' }] })
  expect(subject.send('user', [{ type: 'undo', v: subject.log.length }]).ok).toBe(true)
  expect(subject.subject.items).toEqual(before)
})

test('following the recommendations decides the live forks, leaving irreversible ones and what a decision rejects', () => {
  const subject = session([
    create('o1', outcome('A')),
    create('o2', outcome('B')),
    create('f4', fork('Never reached?', 'o1', 'o2', { recommended: 0 })),
    create('f3', fork('Irreversible?', 'o1', 'o2', { recommended: 1, irreversible: true, premortem: 'Too late' })),
    create('f2', fork('No advice?', 'o1', 'f3')),
    create('f1', fork('First?', 'f2', 'f4', { recommended: 0 })),
  ])
  const { ops, left } = followRecommendations(subject.subject)
  expect(ops).toEqual([{ type: 'decide', fork: id('f1'), branch: 0 }])
  expect(left).toEqual([id('f3')])
})
