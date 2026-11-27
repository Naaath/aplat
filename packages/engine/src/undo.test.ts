// "Undo and redo" of docs/format.md. The first tests replay, one request per step, the path each broken variant of
// formal/UndoRedo.tla takes to break its invariant. In `ship`, v1 creates the model's subject: f1, an irreversible
// fork placed at x 0, whose yes branch leads through f2 to o4, so o4 is in f1's decision context.
import { describe, expect, test } from 'bun:test'
import type { Op } from './model.ts'
import { create, FILING, fork, id, note, outcome, path, session } from './testing.ts'
import { stacks } from './undo.ts'

const ship = () =>
  session([
    create('o4', outcome('Shipped')),
    create('f2', fork('Signed?', 'o4', null)),
    create('f1', fork('Ship it?', 'f2', null, { irreversible: true, at: { x: 0, y: 0 } })),
  ])
const move = (x: number): Op[] => [{ type: 'set', path: path('f1.at'), value: { x, y: 0 } }]
const premortem = (value: string): Op => ({ type: 'set', path: path('f1.premortem'), value })
const undo = (v: number): [{ type: 'undo'; v: number }] => [{ type: 'undo', v }]
const decide = (branch: 0 | 1): Op[] => [{ type: 'decide', fork: id('f1'), branch }]
const redo = (v: number): [{ type: 'redo'; v: number }] => [{ type: 'redo', v }]

describe('the paths of the broken variants of formal/UndoRedo.tla', () => {
  test('revert-by-value: an undo leaves a path another actor wrote since, even back at the entry’s value', () => {
    const s = ship()
    s.send('agent:a', move(1))
    s.send('agent:a', move(0))
    s.send('agent:b', move(1))
    expect(s.send('agent:a', undo(2))).toEqual({ ok: false, error: 'nothing-to-undo', detail: { v: 2 } })
    expect(s.log).toHaveLength(4)
  })

  test('no-undo-conflict: an undo of an item another actor changed since is refused', () => {
    const s = ship()
    s.send('agent:a', [premortem('It shipped broken'), ...move(1)])
    s.send('agent:b', [premortem('It shipped late')])
    expect(s.send('agent:a', undo(2))).toEqual<unknown>({
      ok: false,
      error: 'conflict',
      detail: { item: 'f1', v: 3, actor: 'agent:b' },
    })
  })

  test('kept-empty: kept lists the path an undo left because its actor changed it again since', () => {
    const s = ship()
    s.send('agent:a', [premortem('It shipped broken'), ...move(1)])
    s.send('agent:a', [premortem('It shipped late')])
    expect(s.send('agent:a', undo(2))).toMatchObject({
      ok: true,
      patch: [{ path: 'f1.at', from: { x: 1, y: 0 }, to: { x: 0, y: 0 } }],
      kept: ['f1.premortem'],
    })
  })

  test('agent-revert-ignores-decided: an agent may not undo a change to a context the user decided since', () => {
    const s = ship()
    s.send('agent:a', [premortem('It shipped broken')])
    s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'Shipped, signed' }])
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(s.send('agent:a', undo(3))).toEqual<unknown>({
      ok: false,
      error: 'forbidden',
      detail: { reason: 'decided', fork: 'f1' },
    })
  })
})

describe('undo and redo', () => {
  test('an undo puts each path back and a redo puts back what the undo took away', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'set', path: path('title'), value: 'Filing' }])
    expect(s.send('user', undo(2))).toMatchObject({ ok: true, kept: [] })
    expect(s.subject.title).toBe('')
    expect(s.send('user', redo(3))).toMatchObject({ ok: true, kept: [] })
    expect(s.subject.title).toBe('Filing')
  })

  test('undo after a redo targets the original entry again', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'set', path: path('title'), value: 'Filing' }])
    s.send('user', undo(2))
    s.send('user', redo(3))
    expect(stacks(s.log, 'user')).toEqual({ undo: [2], redo: [] })
    expect(s.send('user', undo(2)).ok).toBe(true)
    expect(s.subject.title).toBe('')
  })

  test('a new entry empties the redo stack, and a done goes on neither stack', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'set', path: path('title'), value: 'Filing' }])
    s.send('user', undo(2))
    s.send('user', [{ type: 'done' }])
    expect(stacks(s.log, 'user')).toEqual({ undo: [], redo: [3] })
    s.send('user', [{ type: 'set', path: path('title'), value: 'Automatic filing' }])
    expect(stacks(s.log, 'user')).toEqual({ undo: [5], redo: [] })
  })

  test('an undo of an entry off the actor’s stack is refused and writes nothing', () => {
    const s = session(FILING)
    expect(s.send('user', undo(1))).toEqual({ ok: false, error: 'not-on-stack', detail: { v: 1 } })
    expect(s.send('agent:a', redo(1))).toEqual({ ok: false, error: 'not-on-stack', detail: { v: 1 } })
    expect(s.send('agent:a', undo(9))).toEqual({ ok: false, error: 'not-on-stack', detail: { v: 9 } })
    expect(s.log).toHaveLength(1)
  })

  test('an undo that would break an invariant is refused with cannot-undo and writes nothing', () => {
    const s = ship()
    s.send('user', [premortem('It shipped broken')])
    s.send('user', [{ type: 'decide', fork: id('f1'), branch: 0 }])
    expect(s.send('user', undo(2))).toEqual<unknown>({
      ok: false,
      error: 'cannot-undo',
      detail: { reason: 'premortem', item: 'f1' },
    })
    expect(s.log).toHaveLength(3)
  })

  test('an undo whose path another actor changed since is a conflict, so the client tells rather than skips', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'set', path: path('o4.text'), value: 'API filing, signed' }])
    s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, paid' }])
    expect(s.send('user', undo(2))).toEqual<unknown>({
      ok: false,
      error: 'conflict',
      detail: { item: 'o4', v: 3, actor: 'agent:a' },
    })
  })

  test('an undo of a create leaves the box another actor moved since', () => {
    const s = session(FILING)
    s.send('user', [create('o9', outcome('Courier'))])
    s.send('agent:a', [{ type: 'set', path: path('o9.at'), value: { x: 0, y: 0 } }])
    expect(s.send('user', undo(2))).toEqual({ ok: false, error: 'nothing-to-undo', detail: { v: 2 } })
  })
})

describe('the two checks of an undo: what it takes back, and the decision it puts back', () => {
  test('a drag is undone even after another actor reworded a box it moved', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'set', path: path('o4.at'), value: { x: 1, y: 1 } }])
    s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, paid' }])
    expect(s.send('user', undo(2)).ok).toBe(true)
  })

  test('the undo of a note’s creation does not depend on the fork the note is on', () => {
    const s = session(FILING)
    s.send('user', [create('n2', note('f1', 'Ask the bursar'))])
    s.send('agent:a', [{ type: 'set', path: path('f1.text'), value: 'Does the filing leave on its own?' }])
    expect(s.send('user', undo(2)).ok).toBe(true)
  })

  test('the undo of a re-point counts the box it points the branch back to', () => {
    const s = session(FILING)
    s.send('user', [{ type: 'connect', fork: id('f2'), branch: 0, to: id('o3') }])
    s.send('agent:a', [{ type: 'set', path: path('o4.text'), value: 'API filing, paid' }])
    expect(s.send('user', undo(2), 2)).toEqual<unknown>({
      ok: false,
      error: 'conflict',
      detail: { item: 'o4', v: 3, actor: 'agent:a' },
    })
  })

  test('the undo of a decision that changed another lands once the user saw the note an agent attached since', () => {
    const s = session(FILING)
    s.send('user', decide(0))
    s.send('user', decide(1))
    s.send('agent:a', [create('n2', note('f2', 'Most funders have one'))])
    expect(s.send('user', undo(3), 4)).toMatchObject({ ok: true, patch: [{ path: 'f1.chosen', to: 0 }] })
  })

  test('the undo of the deletion of a decided fork is judged as a decision from its base', () => {
    const s = session(FILING)
    s.send('user', decide(0))
    s.send('user', [{ type: 'delete', id: id('f1') }])
    s.send('agent:a', [{ type: 'connect', fork: id('f2'), branch: 0, to: id('o5') }])
    expect(s.send('user', undo(3), 3)).toEqual<unknown>({
      ok: false,
      error: 'conflict',
      detail: { item: 'f2', v: 4, actor: 'agent:a' },
    })
  })
})
