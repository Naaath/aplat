import { describe, expect, test } from 'bun:test'
import type { Op } from './model.ts'
import { create, danger, FILING, fork, id, note, outcome, path, session } from './testing.ts'

describe('create', () => {
  test('writes the whole item at <id>.$item', () => {
    const s = session()
    expect(s.send('agent:a', [create('o3', outcome('Manual filing'))])).toMatchObject({
      ok: true,
      patch: [{ path: path('o3.$item'), from: null, to: outcome('Manual filing') }],
    })
  })

  test('refuses an id already in the subject', () => {
    const s = session(FILING)
    expect(s.send('agent:a', [create('o3', outcome('Again'))])).toEqual({
      ok: false,
      error: 'invalid',
      detail: { reason: 'id-taken', op: 0 },
    })
  })

  test('refuses a fork created decided', () => {
    const s = session([create('o3', outcome('Manual'))])
    expect(s.send('user', [create('f1', fork('Leave alone?', 'o3', null, { chosen: 0 }))])).toEqual({
      ok: false,
      error: 'invalid',
      detail: { reason: 'created-decided', op: 0 },
    })
  })
})

describe('delete', () => {
  test('removes the item and what is attached to it, and empties the branches that led to it', () => {
    const s = session(FILING)
    expect(s.send('user', [{ type: 'delete', id: id('f1') }])).toMatchObject({
      ok: true,
      patch: [
        { path: path('f1.$item'), from: fork('Does the filing leave without a manual step?', 'f2', 'o3'), to: null },
        { path: path('n1.$item'), from: note('f1', '3 schools out of 4 ask for it'), to: null },
        { path: path('d1.$item'), from: danger('f1', 'A filing cannot be recalled'), to: null },
      ],
    })
  })

  test('cascades through a note on a danger on the deleted fork', () => {
    const s = session(FILING, [
      create('d2', danger('f2', 'Some funders reject batch files')),
      create('n2', note('d2', 'Source: funder Y')),
    ])
    s.send('user', [{ type: 'delete', id: id('f2') }])
    expect(Object.keys(s.subject.items)).toEqual(['o3', 'o4', 'o5', 'f1', 'n1', 'd1'])
    expect(s.subject.items[id('f1')]).toMatchObject({
      branches: [
        { label: 'Yes', to: null },
        { label: 'No', to: 'o3' },
      ],
    })
  })

  test('refuses an item that does not exist', () => {
    const s = session(FILING)
    expect(s.send('user', [{ type: 'delete', id: id('o9') }])).toEqual({
      ok: false,
      error: 'invalid',
      detail: { reason: 'no-such-item', op: 0 },
    })
  })
})

describe('set', () => {
  test('changes one field, the title and the framing included', () => {
    const s = session(FILING)
    expect(
      s.send('agent:a', [
        { type: 'set', path: path('title'), value: 'Automatic filing' },
        { type: 'set', path: path('f1.branches.0.label'), value: 'Yes, automatically' },
      ]),
    ).toMatchObject({
      ok: true,
      patch: [
        { path: path('title'), from: '', to: 'Automatic filing' },
        { path: path('f1.branches.0.label'), from: 'Yes', to: 'Yes, automatically' },
      ],
    })
  })

  test('records what a moved box held before', () => {
    const s = session(FILING, [{ type: 'set', path: path('o3.at'), value: { x: 290, y: 76 } }])
    expect(s.send('user', [{ type: 'set', path: path('o3.at'), value: { x: 300, y: 80 } }])).toMatchObject({
      ok: true,
      patch: [{ path: path('o3.at'), from: { x: 290, y: 76 }, to: { x: 300, y: 80 } }],
    })
  })

  test('turns a note into a danger and back, keeping its id, text and attachment', () => {
    const s = session(FILING)
    expect(s.send('user', [{ type: 'set', path: path('n1.kind'), value: 'danger' }])).toMatchObject({
      ok: true,
      patch: [{ path: path('n1.kind'), from: 'note', to: 'danger' }],
    })
    expect(s.subject.items[id('n1')]).toEqual(danger('f1', '3 schools out of 4 ask for it'))
    expect(s.send('agent:a', [{ type: 'set', path: path('n1.kind'), value: 'note' }])).toMatchObject({ ok: true })
    expect(s.subject.items[id('n1')]).toEqual(note('f1', '3 schools out of 4 ask for it'))
  })

  test('an agent may not retype a note attached to a decided fork', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(s.send('agent:a', [{ type: 'set', path: path('n1.kind'), value: 'danger' }])).toEqual({
      ok: false,
      error: 'forbidden',
      detail: { reason: 'decided', fork: id('f1') },
    })
  })

  test.each(['f1.$item', 'f1.chosen', 'f1.branches.1.to', 'f1.kind', 'o3.kind', 'o3.on'])(
    'refuses to set %s',
    (raw) => {
      const s = session(FILING)
      expect(s.send('agent:a', [{ type: 'set', path: path(raw), value: null }])).toEqual({
        ok: false,
        error: 'invalid',
        detail: { reason: 'not-settable', op: 0 },
      })
    },
  )

  test.each([
    ['f1.irreversible', 'yes'],
    ['f1.recommended', 2],
    ['f1.decidedBy', 'agent'],
    ['f1.premortem', 3],
    ['f1.branches.0.label', null],
    ['n1.on', 'title'],
    ['n1.kind', 'fork'],
    ['d1.kind', 'outcome'],
    ['o3.at', { x: 0 }],
    ['o3.at', { x: 0, y: 0, z: 0 }],
    ['fr1.size', { w: 520 }],
    ['framing.later', [{ text: 'Funders without an API' }]],
  ] as const)('refuses to set %s to %o, a value of the wrong type', (raw, value) => {
    const s = session(FILING, [create('fr1', { kind: 'frame', text: 'Track', at: null, size: null })])
    expect(s.send('agent:a', [{ type: 'set', path: path(raw), value }])).toEqual({
      ok: false,
      error: 'invalid',
      detail: { reason: 'wrong-value', op: 0 },
    })
  })

  test('refuses a request that changes nothing', () => {
    const s = session(FILING)
    expect(s.send('agent:a', [{ type: 'set', path: path('o3.text'), value: 'Manual filing on the portal' }])).toEqual({
      ok: false,
      error: 'invalid',
      detail: { reason: 'unchanged' },
    })
  })
})

describe('connect', () => {
  test('points a branch at an item, or empties it', () => {
    const s = session(FILING)
    expect(
      s.send('agent:a', [
        { type: 'connect', fork: id('f2'), branch: 1, to: id('o3') },
        { type: 'connect', fork: id('f2'), branch: 0, to: null },
      ]),
    ).toMatchObject({
      ok: true,
      patch: [
        { path: path('f2.branches.1.to'), from: 'o5', to: 'o3' },
        { path: path('f2.branches.0.to'), from: 'o4', to: null },
      ],
    })
  })

  test('refuses a branch of an item that is not a fork', () => {
    const s = session(FILING)
    expect(s.send('agent:a', [{ type: 'connect', fork: id('o3'), branch: 0, to: id('o4') }])).toEqual({
      ok: false,
      error: 'invalid',
      detail: { reason: 'not-a-fork', op: 0 },
    })
  })
})

describe('decide, reopen and done', () => {
  test('decide sets chosen and reopen sets it back to null', () => {
    const s = session(FILING)
    expect(s.send('user', [{ type: 'decide', fork: id('f1'), branch: 1 }])).toMatchObject({
      ok: true,
      patch: [{ path: path('f1.chosen'), from: null, to: 1 }],
    })
    expect(s.send('user', [{ type: 'reopen', fork: id('f1') }])).toMatchObject({
      ok: true,
      patch: [{ path: path('f1.chosen'), from: 1, to: null }],
    })
  })

  test('done closes the round with an empty patch', () => {
    const s = session(FILING)
    expect(s.send('user', [{ type: 'done' }])).toMatchObject({ ok: true, patch: [] })
  })

  test.each([
    [{ type: 'decide', fork: id('f1'), branch: 0 }],
    [{ type: 'reopen', fork: id('f1') }],
    [{ type: 'done' }],
  ] as const)('an agent may not send %o', (op) => {
    const s = session(FILING)
    expect(s.send('agent:a', [{ type: 'set', path: path('o3.text'), value: 'Portal' }, op])).toEqual({
      ok: false,
      error: 'forbidden',
      detail: { reason: 'user-only', op: 1 },
    })
  })
})

describe('a request', () => {
  test('applies its operations in order, each on what the previous ones left', () => {
    const s = session(FILING)
    expect(
      s.send('agent:a', [
        create('o9', outcome('draft')),
        { type: 'set', path: path('o9.text'), value: 'Regional hub' },
      ]),
    ).toMatchObject({
      ok: true,
      patch: [
        { path: path('o9.$item'), from: null, to: outcome('draft') },
        { path: path('o9.text'), from: 'draft', to: 'Regional hub' },
      ],
    })
  })

  test('is refused as unchanged when its operations leave the subject as it was', () => {
    const s = session(FILING)
    expect(
      s.send('agent:a', [
        { type: 'set', path: path('o3.text'), value: 'Portal' },
        { type: 'set', path: path('o3.text'), value: 'Manual filing on the portal' },
      ]),
    ).toEqual({ ok: false, error: 'invalid', detail: { reason: 'unchanged' } })
  })

  test('judges every path of the patch: a later real change is accepted after a first path that cancels', () => {
    const s = session(FILING)
    expect(
      s.send('agent:a', [
        create('n9', note('f2', 'x')),
        { type: 'delete', id: id('n9') },
        { type: 'set', path: path('o3.text'), value: 'Portal' },
      ]),
    ).toMatchObject({ ok: true })
  })

  test('is refused as unchanged when every path of the patch cancels out', () => {
    const s = session(FILING)
    expect(
      s.send('agent:a', [
        create('n9', note('f2', 'x')),
        { type: 'delete', id: id('n9') },
        { type: 'set', path: path('o3.text'), value: 'Portal' },
        { type: 'set', path: path('o3.text'), value: 'Manual filing on the portal' },
      ]),
    ).toEqual({ ok: false, error: 'invalid', detail: { reason: 'unchanged' } })
  })

  test.each<Op[][]>([
    [[{ type: 'done' }, { type: 'done' }]],
    [[{ type: 'done' }, { type: 'set', path: path('o3.text'), value: 'Manual filing on the portal' }]],
  ])('is refused as unchanged when a done does not stand alone: %o', (ops) => {
    const s = session(FILING)
    expect(s.send('user', ops)).toEqual({ ok: false, error: 'invalid', detail: { reason: 'unchanged' } })
  })

  test('writes in its patch only the paths that change', () => {
    const s = session(FILING)
    expect(
      s.send('agent:a', [
        { type: 'set', path: path('o3.text'), value: 'Manual filing on the portal' },
        { type: 'set', path: path('o4.text'), value: 'Filing through the API' },
      ]),
    ).toMatchObject({ ok: true, patch: [{ path: path('o4.text'), from: 'API filing', to: 'Filing through the API' }] })
  })

  test('refuses a base the subject has not reached', () => {
    const s = session(FILING)
    expect(s.send('user', [{ type: 'done' }], 2)).toEqual({
      ok: false,
      error: 'invalid',
      detail: { reason: 'base-ahead' },
    })
  })
})
