import { expect, test } from 'bun:test'
import { agentChanges, canClose, createdBy, newSinceDone, report } from './report.ts'
import { create, danger, FILING, fork, id, note, outcome, path, session } from './testing.ts'

const done = { type: 'done' } as const

test('a v that is not a done entry is not a round', () => {
  const s = session(FILING)
  s.send('user', [done])
  expect(report(s.log, 1)).toEqual({ ok: false, error: 'not-a-round', detail: { round: 1 } })
})

test('a done among other operations does not close a round', () => {
  const s = session(FILING)
  expect(s.send('user', [{ type: 'set', path: path('o3.text'), value: 'Portal' }, done]).ok).toBe(true)
  expect(report(s.log, 2)).toEqual({ ok: false, error: 'not-a-round', detail: { round: 2 } })
  expect(canClose(s.log)).toBe(true)
})

test('Done can close a round once anyone wrote since the last done, and not before', () => {
  const s = session(FILING)
  expect(canClose(s.log)).toBe(true)
  s.send('user', [done])
  expect(canClose(s.log)).toBe(false)
  s.send('agent:a', [{ type: 'set', path: path('o3.text'), value: 'Portal' }])
  expect(canClose(s.log)).toBe(true)
  s.send('user', [done])
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 1 }])
  expect(canClose(s.log)).toBe(true)
  expect(canClose([])).toBe(false)
})

test('describes what the user decided, wrote and deleted in the round', () => {
  const s = session(FILING)
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 1 }])
  s.send('user', [{ type: 'set', path: path('o3.text'), value: 'Portal' }])
  s.send('user', [{ type: 'delete', id: id('f2') }])
  s.send('user', [done])
  expect(report(s.log, 5)).toEqual<unknown>({
    ok: true,
    report: {
      round: 5,
      decisions: [{ fork: 'f1', chosen: 1, label: 'No' }],
      changes: [
        { path: 'f1.chosen', found: null, left: 1 },
        { path: 'o3.text', found: 'Manual filing on the portal', left: 'Portal' },
        { path: 'f2.$item', found: fork('Does every funder have an API?', 'o4', 'o5'), left: null },
        { path: 'f1.branches.0.to', found: 'f2', left: null },
      ],
      removed: [{ id: 'f2', cascade: [] }],
    },
  })
})

test('leaves the boxes the user moved or resized out of the changes', () => {
  const s = session([...FILING, create('fr1', { kind: 'frame', text: 'Track', at: null, size: null })])
  s.send('user', [
    { type: 'set', path: path('o3.at'), value: { x: 290, y: 76 } },
    { type: 'set', path: path('f1.at'), value: { x: 0, y: 0 } },
  ])
  s.send('user', [{ type: 'set', path: path('fr1.size'), value: { w: 520, h: 300 } }])
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
  s.send('user', [done])
  expect(report(s.log, 5)).toEqual<unknown>({
    ok: true,
    report: {
      round: 5,
      decisions: [{ fork: 'f1', chosen: 0, label: 'Yes' }],
      changes: [{ path: 'f1.chosen', found: null, left: 0 }],
      removed: [],
    },
  })
})

test('a deletion lists what its cascade took', () => {
  const s = session(FILING)
  s.send('user', [{ type: 'delete', id: id('f1') }])
  s.send('user', [done])
  expect(report(s.log, 3)).toMatchObject({ report: { removed: [{ id: 'f1', cascade: ['n1', 'd1'] }] } })
})

test('says what a path is now when another actor changed it since', () => {
  const s = session(FILING)
  s.send('user', [{ type: 'set', path: path('o3.text'), value: 'Portal' }])
  s.send('user', [done])
  s.send('agent:a', [{ type: 'set', path: path('o3.text'), value: 'Portal only' }])
  expect(report(s.log, 3)).toMatchObject({
    report: {
      changes: [{ path: 'o3.text', found: 'Manual filing on the portal', left: 'Portal', now: 'Portal only' }],
    },
  })
})

test('keeps a path the user put back after another actor’s edit, and leaves out the agent’s own writes', () => {
  const s = session(FILING)
  s.send('agent:a', [{ type: 'set', path: path('o3.text'), value: 'Portal only' }])
  s.send('user', [{ type: 'set', path: path('o3.text'), value: 'Manual filing on the portal' }])
  s.send('user', [done])
  expect(report(s.log, 4)).toMatchObject({
    report: { changes: [{ path: 'o3.text', found: 'Portal only', left: 'Manual filing on the portal' }] },
  })
})

test('folds the writes to an item the user created into its $item, and leaves out one created and deleted in the round', () => {
  const s = session(FILING)
  s.send('user', [create('o9', outcome('draft'))])
  s.send('user', [{ type: 'set', path: path('o9.text'), value: 'Courier' }])
  s.send('user', [{ type: 'delete', id: id('o9') }])
  s.send('user', [
    create('n9', note('f2', 'draft')),
    { type: 'set', path: path('n9.text'), value: 'Funder X, by phone' },
  ])
  s.send('user', [done])
  expect(report(s.log, 6)).toMatchObject({
    report: {
      changes: [{ path: 'n9.$item', found: null, left: note('f2', 'Funder X, by phone') }],
      removed: [{ id: 'o9', cascade: [] }],
    },
  })
})

test('a round starts after the previous done', () => {
  const s = session(FILING)
  s.send('user', [create('d9', danger('f2', 'Some funders reject batch files'))])
  s.send('user', [done])
  s.send('user', [
    { type: 'reopen', fork: id('f1') },
    { type: 'decide', fork: id('f2'), branch: 0 },
  ])
  s.send('user', [done])
  expect(report(s.log, 5)).toEqual<unknown>({
    ok: true,
    report: {
      round: 5,
      decisions: [{ fork: 'f2', chosen: 0, label: 'Yes' }],
      changes: [{ path: 'f2.chosen', found: null, left: 0 }],
      removed: [],
    },
  })
})

test('lists a decision on a fork the user created in the same round', () => {
  const s = session(FILING)
  s.send('user', [create('f9', fork('Does the funder sign receipts?', 'o4', 'o5'))])
  s.send('user', [{ type: 'decide', fork: id('f9'), branch: 1 }])
  s.send('user', [done])
  expect(report(s.log, 4)).toMatchObject({ report: { decisions: [{ fork: 'f9', chosen: 1, label: 'No' }] } })
})

test('gives each decision as it stood at the end of its round, whatever the user decided later', () => {
  const s = session(FILING)
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 1 }])
  s.send('user', [done])
  s.send('user', [
    { type: 'decide', fork: id('f1'), branch: 0 },
    { type: 'decide', fork: id('f2'), branch: 0 },
  ])
  s.send('user', [done])
  const answer = report(s.log, 3)
  expect(answer.ok && answer.report.decisions).toEqual<unknown>([{ fork: 'f1', chosen: 1, label: 'No' }])
})

test('new: what an agent created or changed since the last done and that still stands', () => {
  const s = session(FILING)
  s.send('agent:a', [{ type: 'set', path: path('o5.text'), value: 'Batch filing, nightly' }])
  expect(newSinceDone(s.log).size).toBe(0)
  s.send('user', [done])
  s.send('agent:a', [create('o6', outcome('Paper filing'))])
  s.send('agent:a', [{ type: 'set', path: path('f2.text'), value: 'Does each funder have an API?' }])
  s.send('agent:a', [create('o7', outcome('Wait and see'))])
  s.send('agent:a', [{ type: 'delete', id: id('o7') }])
  s.send('agent:a', [{ type: 'delete', id: id('n1') }])
  s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, daily' }])
  s.send('user', [{ type: 'delete', id: id('o4') }])
  s.send('agent:a', [{ type: 'set', path: path('o3.at'), value: { x: 0, y: 400 } }])
  s.send('agent:a', [{ type: 'set', path: path('title'), value: 'Filing' }])
  s.send('user', [{ type: 'set', path: path('o5.text'), value: 'Batch filing' }])
  expect<string[]>([...newSinceDone(s.log)].toSorted()).toEqual(['f2', 'o6'])
  s.send('user', [done])
  expect(newSinceDone(s.log).size).toBe(0)
})

test('each item is shown with the actor who created it, whoever edited it since', () => {
  const s = session(FILING)
  s.send('user', [create('n9', note('f2', 'Funder X files by phone'))])
  s.send('agent:b', [{ type: 'set', path: path('n9.text'), value: 'Funder X files by fax' }])
  s.send('user', [{ type: 'set', path: path('d1.text'), value: 'A filing is final' }])
  s.send('user', [
    { type: 'delete', id: id('o3') },
    { type: 'delete', id: id('n1') },
  ])
  s.send('agent:b', [create('o3', outcome('Paper filing'))])
  const creators = createdBy(s.log)
  expect(creators.get(id('n9'))).toBe('user')
  expect(creators.get(id('d1'))).toBe('agent:a')
  expect(creators.get(id('o3'))).toBe('agent:b')
  expect(creators.has(id('n1'))).toBe(false)
  expect(creators.size).toBe(Object.keys(s.subject.items).length)
})

test('what agents changed is empty before the first done', () => {
  const s = session(FILING)
  s.send('agent:a', [{ type: 'set', path: path('o5.text'), value: 'Batch filing, nightly' }])
  expect(agentChanges(s.log)).toEqual([])
})

test('what agents changed since the last done: one row per item, in the order of its latest agent write', () => {
  const s = session(FILING)
  s.send('user', [done])
  s.send('agent:a', [{ type: 'set', path: path('f2.text'), value: 'Does each funder have an API?' }])
  s.send('agent:b', [create('o6', outcome('Paper filing'))])
  s.send('agent:b', [{ type: 'delete', id: id('n1') }])
  s.send('agent:a', [{ type: 'set', path: path('f2.recommended'), value: 1 }])
  expect(agentChanges(s.log)).toEqual<unknown>([
    { target: 'o6', what: 'created', actor: 'agent:b', v: 4 },
    { target: 'n1', what: 'deleted', text: '3 schools out of 4 ask for it', actor: 'agent:b', v: 5 },
    { target: 'f2', what: 'changed', fields: ['text', 'recommended'], actor: 'agent:a', v: 6 },
  ])
})

test('what agents changed leaves out moves, the user’s own writes, and items deleted since', () => {
  const s = session(FILING)
  s.send('user', [done])
  s.send('agent:a', [{ type: 'set', path: path('o3.at'), value: { x: 0, y: 400 } }])
  s.send('user', [{ type: 'set', path: path('o5.text'), value: 'Batch filing' }])
  s.send('user', [create('n9', note('f2', 'Funder X files by phone'))])
  s.send('agent:a', [create('o7', outcome('Wait and see'))])
  s.send('user', [{ type: 'delete', id: id('o7') }])
  s.send('agent:a', [create('o8', outcome('Courier'))])
  s.send('agent:a', [{ type: 'delete', id: id('o8') }])
  s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, daily' }])
  s.send('user', [{ type: 'delete', id: id('o4') }])
  expect(agentChanges(s.log)).toEqual([])
})

test('what agents changed lists the title and each framing field as its own row', () => {
  const s = session(FILING)
  s.send('user', [done])
  s.send('agent:a', [{ type: 'set', path: path('title'), value: 'Filing' }])
  s.send('agent:a', [{ type: 'set', path: path('framing.given'), value: ['Schools file once a month'] }])
  expect(agentChanges(s.log)).toEqual<unknown>([
    { target: 'title', what: 'changed', fields: [], actor: 'agent:a', v: 3 },
    { target: 'framing.given', what: 'changed', fields: [], actor: 'agent:a', v: 4 },
  ])
})

test('an item the user created since the last done, then an agent edited, reads as changed, not created', () => {
  const s = session(FILING)
  s.send('user', [done])
  s.send('user', [create('n9', note('f2', 'Funder X files by phone'))])
  s.send('agent:a', [{ type: 'set', path: path('n9.text'), value: 'Funder X files by fax' }])
  expect(agentChanges(s.log)).toEqual<unknown>([
    { target: 'n9', what: 'changed', fields: ['text'], actor: 'agent:a', v: 4 },
  ])
})

test('a deletion the user undid in the round is neither removed nor changed', () => {
  const s = session(FILING)
  s.send('user', [done])
  s.send('user', [{ type: 'delete', id: id('f1') }])
  s.send('user', [{ type: 'undo', v: 3 }])
  s.send('user', [done])
  expect(report(s.log, 5)).toEqual<unknown>({ ok: true, report: { round: 5, decisions: [], changes: [], removed: [] } })
})

test('a deletion undone then redone, or done again, is removed once with its cascade', () => {
  const redone = session(FILING)
  redone.send('user', [{ type: 'delete', id: id('f1') }])
  redone.send('user', [{ type: 'undo', v: 2 }])
  redone.send('user', [{ type: 'redo', v: 3 }])
  redone.send('user', [done])
  const again = session(FILING)
  again.send('user', [{ type: 'delete', id: id('f1') }])
  again.send('user', [{ type: 'undo', v: 2 }])
  again.send('user', [{ type: 'delete', id: id('f1') }])
  again.send('user', [done])
  for (const s of [redone, again]) {
    const answer = report(s.log, 5)
    if (!answer.ok) throw new Error('not a round')
    expect(answer.report.removed).toEqual([{ id: id('f1'), cascade: expect.arrayContaining(['n1', 'd1']) }])
    expect(answer.report.changes).toHaveLength(3)
    expect(answer.report.changes.every(({ left }) => left === null)).toBe(true)
  }
})

test('an undo of an earlier round is a change, and an undo or a redo of the same round cancels what it reverts', () => {
  const s = session(FILING)
  s.send('user', [{ type: 'delete', id: id('n1') }])
  s.send('user', [done])
  s.send('user', [{ type: 'undo', v: 2 }])
  s.send('user', [done])
  s.send('user', [{ type: 'redo', v: 4 }])
  s.send('user', [{ type: 'undo', v: 2 }])
  s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
  s.send('user', [{ type: 'undo', v: 8 }])
  s.send('user', [done])
  expect(report(s.log, 5)).toMatchObject({
    report: {
      changes: [{ path: 'n1.$item', found: null, left: note('f1', '3 schools out of 4 ask for it') }],
      removed: [],
    },
  })
  expect(report(s.log, 10)).toEqual<unknown>({
    ok: true,
    report: { round: 10, decisions: [], changes: [], removed: [] },
  })
  const t = session(FILING)
  t.send('user', [{ type: 'delete', id: id('n1') }])
  t.send('user', [done])
  t.send('user', [{ type: 'undo', v: 2 }])
  t.send('user', [{ type: 'redo', v: 4 }])
  t.send('user', [done])
  expect(report(t.log, 6)).toEqual<unknown>({ ok: true, report: { round: 6, decisions: [], changes: [], removed: [] } })
})
