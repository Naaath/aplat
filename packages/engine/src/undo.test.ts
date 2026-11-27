// "Undo and redo" of docs/format.md. The first tests replay, one request per step, the path each broken variant of
// formal/UndoRedo.tla takes to break its invariant. In `ship`, v1 creates the model's subject: f1, an irreversible
// fork placed at x 0, whose yes branch leads through f2 to o4, so o4 is in f1's decision context.
import { describe, expect, test } from 'bun:test'
import type { Op } from './model.ts'
import { create, fork, id, outcome, path, session } from './testing.ts'

const ship = () =>
  session([
    create('o4', outcome('Shipped')),
    create('f2', fork('Signed?', 'o4', null)),
    create('f1', fork('Ship it?', 'f2', null, { irreversible: true, at: { x: 0, y: 0 } })),
  ])
const move = (x: number): Op[] => [{ type: 'set', path: path('f1.at'), value: { x, y: 0 } }]
const premortem = (value: string): Op => ({ type: 'set', path: path('f1.premortem'), value })
const undo = (v: number): [{ type: 'undo'; v: number }] => [{ type: 'undo', v }]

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
