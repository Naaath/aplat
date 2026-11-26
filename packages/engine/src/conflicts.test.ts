// "Conflicts" and the decision-context rule of docs/format.md. The first tests replay, one request per step, the
// path each broken variant of formal/Conflicts.tla takes to break its invariant: the engine must refuse its last
// step. v1 lays the model's subject: f1 to f2 or o3, f2 to o4 or o5, danger d1 on f1 (and note n1).
import { describe, expect, test } from 'bun:test'
import { create, danger, FILING, id, note, path, session } from './testing.ts'

const conflict = (item: string, v: number, actor: string) => ({
  ok: false,
  error: 'conflict',
  detail: { item, v, actor },
})
const decided = (fork: string) => ({ ok: false, error: 'forbidden', detail: { reason: 'decided', fork } })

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
})

describe('the decision context', () => {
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
