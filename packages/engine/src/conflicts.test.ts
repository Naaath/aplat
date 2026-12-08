// "Conflicts" and the decision-context rule of docs/format.md. The first tests replay, one request per step, the
// path each broken variant of formal/Conflicts.tla takes to break its invariant: the engine must refuse its last
// step. v1 lays the model's subject: f1 to f2 or o3, f2 to o4 or o5, danger d1 on f1 (and note n1).
import { describe, expect, test } from 'bun:test'
import { create, danger, FILING, fork, id, note, outcome, path, session } from './testing.ts'

const conflict = (item: string, v: number, actor: string) => ({
  ok: false,
  error: 'conflict',
  detail: { item, v, actor },
})
const decided = (f: string) => ({ ok: false, error: 'forbidden', detail: { reason: 'decided', fork: f } })

describe('the paths of the broken variants of formal/Conflicts.tla', () => {
  test('decide-footprint-fork-only: a decision on a fork whose subtree an agent reworded since is refused', () => {
    const s = session(FILING)
    s.send('agent:a', [{ type: 'set', path: path('f2.text'), value: 'Does any funder have an API?' }], 1)
    expect(s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }], 1)).toEqual<unknown>(
      conflict('f2', 2, 'agent:a'),
    )
  })

  test('footprint-now-only: a decision whose danger an agent deleted since is refused', () => {
    const s = session(FILING)
    s.send('agent:a', [{ type: 'delete', id: id('d1') }], 1)
    expect(s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }], 1)).toEqual<unknown>(
      conflict('d1', 2, 'agent:a'),
    )
  })

  test('footprint-at-base: a decision whose danger the user moved under the fork, and an agent deleted since, is refused', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'set', path: path('d1.on'), value: 'o4' }], 1)
    s.send('agent:a', [{ type: 'delete', id: id('d1') }], 2)
    expect(s.send('user', [{ type: 'decide', fork: id('f2'), branch: 0 }], 1)).toEqual<unknown>(
      conflict('d1', 3, 'agent:a'),
    )
  })

  test('agent-changes-decided and context-stops-one-level: an agent may not reword an outcome two levels under a decided fork', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }], 1)
    expect(s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, paid' }], 1)).toEqual<unknown>(
      decided('f1'),
    )
  })

  test('agent-changes-decided-danger: an agent may not delete a danger attached to a decided fork', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }], 1)
    expect(s.send('agent:a', [{ type: 'delete', id: id('d1') }], 1)).toEqual<unknown>(decided('f1'))
  })

  test('footprint-without-parents: an edit under a question another actor reworded since is refused', () => {
    const s = session(FILING)
    s.send('agent:a', [{ type: 'set', path: path('f2.text'), value: 'Does any funder have an API?' }], 1)
    expect(s.send('user', [{ type: 'set', path: path('o4.text'), value: 'API filing, signed' }], 1)).toEqual<unknown>(
      conflict('f2', 2, 'agent:a'),
    )
  })

  test('own-entries-conflict: an actor’s own entries since its base never conflict', () => {
    const s = session(FILING)
    s.send('agent:a', [{ type: 'set', path: path('f2.text'), value: 'Does any funder have an API?' }], 1)
    expect(s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, paid' }], 1).ok).toBe(true)
  })

  test('undo-footprint-of-entry: a danger an agent attached to a decided context since never blocks undoing the decision (#7)', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    s.send('agent:a', [create('d2', danger('f2', 'Some funders reject batch files'))])
    expect(s.send('user', [{ type: 'undo', v: 2 }]).ok).toBe(true)
    expect(s.subject.items[id('f1')]).toMatchObject({ chosen: null })
  })

  test('undo-always-reopens: undoing a reopening puts the decision back only on the context the user saw', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }], 1)
    s.send('user', [{ type: 'reopen', fork: id('f1') }], 1)
    s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, paid' }])
    expect(s.send('user', [{ type: 'undo', v: 3 }], 1)).toEqual<unknown>(conflict('o4', 4, 'agent:a'))
  })

  test('undo-judged-after-entry: a decision an undo puts back is judged from the undo’s base, not the reverted entry', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }], 1)
    s.send('agent:a', [create('d2', danger('f2', 'Some funders reject batch files'))])
    s.send('user', [{ type: 'reopen', fork: id('f1') }], 1)
    expect(s.send('user', [{ type: 'undo', v: 4 }], 1)).toEqual<unknown>(conflict('d2', 3, 'agent:a'))
  })
})

describe('conflicts', () => {
  test('a stale delete conflicts with a note another actor attached to the deleted item since', () => {
    const s = session(FILING)
    s.send('user', [create('n9', note('f2', 'Funder X confirmed by phone'))], 1)
    expect(s.send('agent:a', [{ type: 'delete', id: id('f2') }], 1)).toEqual<unknown>(conflict('n9', 2, 'user'))
  })

  test('a stale delete conflicts with a branch another actor pointed at the item since', () => {
    const s = session(FILING, [create('o9', { kind: 'outcome', text: 'Courier', at: null })])
    s.send('user', [{ type: 'connect', fork: id('f2'), branch: 1, to: id('o9') }], 2)
    expect(s.send('agent:a', [{ type: 'delete', id: id('o9') }], 2)).toEqual<unknown>(conflict('f2', 3, 'user'))
  })

  test('two agent sessions are two actors', () => {
    const s = session(FILING)
    s.send('agent:b', [{ type: 'set', path: path('f2.text'), value: 'Does any funder have an API?' }], 1)
    expect(s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, paid' }], 1)).toEqual<unknown>(
      conflict('f2', 2, 'agent:b'),
    )
  })

  test('a stale title conflicts only with a change of the title', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'set', path: path('o3.text'), value: 'Portal' }], 1)
    s.send('user', [{ type: 'set', path: path('title'), value: 'Automatic filing' }], 1)
    expect(s.send('agent:a', [{ type: 'set', path: path('title'), value: 'Filing' }], 1)).toEqual<unknown>(
      conflict('title', 3, 'user'),
    )
  })

  test('a position another actor moved never conflicts', () => {
    const s = session(FILING)
    s.send('agent:a', [{ type: 'set', path: path('f2.at'), value: { x: 290, y: 0 } }], 1)
    expect(s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }], 1).ok).toBe(true)
  })

  test.each([
    ['o3.at', { x: 290, y: 76 }],
    ['fr1.size', { w: 520, h: 300 }],
  ] as const)('a %s gesture lands on a box another actor reworded since', (raw, value) => {
    const s = session(FILING, [create('fr1', { kind: 'frame', text: 'Track', at: null, size: null })])
    s.send('agent:a', [{ type: 'set', path: path(`${raw.split('.')[0]}.text`), value: 'Renamed' }], 2)
    expect(s.send('user', [{ type: 'set', path: path(raw), value }], 2).ok).toBe(true)
  })

  test('a decision is judged on what the operations before it in the request reach', () => {
    const s = session([
      create('o3', outcome('Manual filing on the portal')),
      create('o9', outcome('Courier')),
      create('f5', fork('Does the funder accept paper?', 'o9', null)),
      create('f1', fork('Does the filing leave without a manual step?', null, 'o3')),
    ])
    s.send('agent:a', [{ type: 'set', path: path('o9.text'), value: 'Courier, signed on delivery' }], 1)
    expect(
      s.send(
        'user',
        [
          { type: 'connect', fork: id('f1'), branch: 0, to: id('f5') },
          { type: 'decide', fork: id('f1'), branch: 0 },
        ],
        1,
      ),
    ).toEqual<unknown>(conflict('o9', 2, 'agent:a'))
  })
})

// One test per row of the table of "Conflicts": a stale request against an entry another actor wrote since.
describe('footprints', () => {
  test('create: the item the new note attaches to', () => {
    const s = session(FILING)
    s.send('agent:a', [{ type: 'set', path: path('f2.text'), value: 'Does any funder have an API?' }], 1)
    expect(s.send('user', [create('n9', note('f2', 'Funder X confirmed'))], 1)).toEqual<unknown>(
      conflict('f2', 2, 'agent:a'),
    )
  })

  test('set on a note: the item it is on', () => {
    const s = session(FILING)
    s.send('agent:a', [{ type: 'set', path: path('f1.text'), value: 'Does the filing leave on its own?' }], 1)
    expect(
      s.send('user', [{ type: 'set', path: path('n1.text'), value: 'Most schools ask for it' }], 1),
    ).toEqual<unknown>(conflict('f1', 2, 'agent:a'))
  })

  test('set of on: the item the note moves to', () => {
    const s = session(FILING)
    s.send('agent:a', [{ type: 'set', path: path('o3.text'), value: 'Portal' }], 1)
    expect(s.send('user', [{ type: 'set', path: path('n1.on'), value: 'o3' }], 1)).toEqual<unknown>(
      conflict('o3', 2, 'agent:a'),
    )
  })

  test('set: the note itself, which another actor moved', () => {
    const s = session(FILING)
    s.send('agent:a', [{ type: 'set', path: path('n1.on'), value: 'f2' }], 1)
    expect(
      s.send('user', [{ type: 'set', path: path('n1.text'), value: 'Most schools ask for it' }], 1),
    ).toEqual<unknown>(conflict('n1', 2, 'agent:a'))
  })

  test.each([
    ['o3', 'the new target'],
    ['o5', 'the target the branch leaves'],
    ['f1', 'a fork with a branch to the fork'],
  ])('connect: %s, %s', (x) => {
    const s = session(FILING)
    s.send('agent:a', [{ type: 'set', path: path(`${x}.text`), value: 'Renamed' }], 1)
    expect(s.send('user', [{ type: 'connect', fork: id('f2'), branch: 1, to: id('o3') }], 1)).toEqual<unknown>(
      conflict(x, 2, 'agent:a'),
    )
  })

  test('a request is judged on the subject its own earlier operations and the entries of its own actor left', () => {
    const s = session([
      create('o3', outcome('Out 3')),
      create('o9', outcome('Out 9')),
      create('o10', outcome('Out 10')),
      create('f5', fork('Under?', 'o9', null)),
      create('f1', fork('Top?', null, 'o3')),
    ])
    s.send('user', [{ type: 'connect', fork: id('f5'), branch: 1, to: id('o10') }], 1)
    s.send('agent:a', [{ type: 'set', path: path('o10.text'), value: 'Out 10 reworded' }], 2)
    expect(
      s.send(
        'user',
        [
          { type: 'connect', fork: id('f1'), branch: 0, to: id('f5') },
          { type: 'decide', fork: id('f1'), branch: 0 },
        ],
        1,
      ),
    ).toEqual<unknown>(conflict('o10', 3, 'agent:a'))
  })

  // #49: the page sends a gesture with the base the user saw, which can predate the user's own entries.
  test('decide: a note the user moved under the fork, which an agent detached since', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'set', path: path('n1.on'), value: 'o4' }], 1)
    s.send('agent:a', [{ type: 'set', path: path('n1.on'), value: null }], 2)
    expect(s.send('user', [{ type: 'decide', fork: id('f2'), branch: 0 }], 1)).toEqual<unknown>(
      conflict('n1', 3, 'agent:a'),
    )
  })

  test('reopen: the fork alone, so a danger an agent attached to the decided context since does not count', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }], 1)
    s.send('agent:a', [create('d9', danger('f2', 'Some funders reject batch files'))], 2)
    expect(s.send('user', [{ type: 'reopen', fork: id('f1') }], 2).ok).toBe(true)
  })

  test('decide: an item the user’s own entries took out of reach since does not count', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'connect', fork: id('f1'), branch: 0, to: id('o3') }], 1)
    s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, paid' }], 2)
    expect(s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }], 1).ok).toBe(true)
  })
})

describe('the decision context', () => {
  test('runs through a world fork to everything it leads to', () => {
    const s = session(FILING, [
      create('w1', fork('Will the funder open its API?', 'o4', 'o5', { decidedBy: 'world' })),
      { type: 'connect', fork: id('f1'), branch: 0, to: id('w1') },
    ])
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(s.send('agent:a', [{ type: 'set', path: path('o5.text'), value: 'Batch filing, weekly' }])).toEqual<unknown>(
      decided('f1'),
    )
  })

  test('an agent may still attach a new danger to a decided fork', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(s.send('agent:a', [create('d9', danger('f1', 'Funders fine incomplete files'))]).ok).toBe(true)
  })

  test('forbidden is judged on the subject before the request: an agent may create a note on a decided fork and set its text', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(
      s.send('agent:a', [
        create('n9', note('f1', 'draft')),
        { type: 'set', path: path('n9.text'), value: 'Source: funder Y, Oct 2026' },
      ]).ok,
    ).toBe(true)
  })

  test('an agent may not move a note out of a decided context', () => {
    const s = session(FILING, [create('o9', { kind: 'outcome', text: 'Courier', at: null })])
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(s.send('agent:a', [{ type: 'set', path: path('n1.on'), value: 'o9' }])).toEqual<unknown>(decided('f1'))
  })

  test('an agent may not move an existing note or danger into a decided context (#83)', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f2'), branch: 0 }])
    expect(s.send('agent:a', [{ type: 'set', path: path('d1.on'), value: 'o4' }])).toEqual<unknown>(decided('f2'))
    expect(s.send('agent:a', [{ type: 'set', path: path('n1.on'), value: 'o4' }])).toEqual<unknown>(decided('f2'))
  })

  test('a note attached to a danger on a decided fork is frozen too (#8)', () => {
    const s = session(FILING, [create('n9', note('d1', 'Source of danger'))])
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(s.send('agent:a', [{ type: 'set', path: path('n9.text'), value: 'Edited' }])).toEqual<unknown>(decided('f1'))
  })

  test('an agent may reposition a box of a decided context for tidy (#8)', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(s.send('agent:a', [{ type: 'set', path: path('o4.at'), value: { x: 580, y: 0 } }]).ok).toBe(true)
  })

  test('an agent that changes a decided context and puts it back in one request is refused as forbidden', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(
      s.send('agent:a', [
        { type: 'set', path: path('o4.text'), value: 'API filing, paid' },
        { type: 'set', path: path('o4.text'), value: 'API filing' },
      ]),
    ).toEqual<unknown>(decided('f1'))
  })

  test('an agent may not reword the decided fork itself', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(s.send('agent:a', [{ type: 'set', path: path('f1.text'), value: 'Leave alone?' }])).toEqual<unknown>(
      decided('f1'),
    )
  })

  test('the branch the user did not choose stays frozen too', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(s.send('agent:a', [{ type: 'set', path: path('o3.text'), value: 'Portal' }])).toEqual<unknown>(decided('f1'))
  })

  test('the user may change a decided context, and the agent may once it is reopened', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    s.send('user', [{ type: 'set', path: path('o4.text'), value: 'API filing, signed' }])
    s.send('user', [{ type: 'reopen', fork: id('f1') }])
    expect(s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, paid' }]).ok).toBe(true)
  })
})
