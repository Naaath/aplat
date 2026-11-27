import { expect, test } from 'bun:test'
import type { Id, Item, Point, Size, Subject } from './model.ts'
import { place as placeSized } from './place.ts'
import { create, FILING, fork, note, outcome, path, session } from './testing.ts'

/** Boxes as the page draws them: a fork 220 by 64, an outcome 200 by 48, a note or a danger 240 by 68. */
const SIZES: Record<Item['kind'], Size> = {
  fork: { w: 220, h: 64 },
  outcome: { w: 200, h: 48 },
  note: { w: 240, h: 68 },
  danger: { w: 240, h: 68 },
  frame: { w: 400, h: 260 },
}
const sized = (subject: Subject) => (id: Id) => SIZES[subject.items[id]?.kind ?? 'fork']
const place = (subject: Subject) => placeSized(subject, sized(subject))

test('places an unplaced subject from its top: branches one column right, annotations below, nothing overlapping', () => {
  expect<Record<string, Point>>(place(session(FILING).subject)).toEqual({
    f1: { x: 0, y: 0 },
    o3: { x: 400, y: 88 },
    f2: { x: 400, y: 0 },
    o4: { x: 800, y: 0 },
    o5: { x: 800, y: 88 },
    n1: { x: 16, y: 88 },
    d1: { x: 16, y: 180 },
  })
})

test('places only the unplaced boxes, around those already on the canvas', () => {
  const s = session([
    create('o1', { ...outcome('Already there'), at: { x: 400, y: 0 } }),
    create('o2', outcome('New')),
    create('f1', fork('Leave alone?', 'o2', 'o1', { at: { x: 0, y: 0 } })),
  ])
  expect<Record<string, Point>>(place(s.subject)).toEqual({ o2: { x: 400, y: 72 } })
})

test('a box within 24 of the spot pushes it to 24 below that box, by its own height; one 24 away does not', () => {
  const s = session([
    create('o1', { ...outcome('Close'), at: { x: 623, y: 50 } }),
    create('o3', { ...outcome('Just clear'), at: { x: 176, y: 122 } }),
    create('o2', outcome('New')),
    create('f1', fork('Leave alone?', 'o2', null, { at: { x: 0, y: 0 } })),
  ])
  expect<Record<string, Point>>(place(s.subject)).toEqual({ o2: { x: 400, y: 122 } })
})

test('notes stack under their box, each as tall as the page draws it', () => {
  const s = session([
    create('o1', outcome('Alone')),
    create('n1', note('o1', 'First')),
    create('n2', note('o1', 'Second')),
  ])
  const tall = (id: Id) => (id === 'n1' ? { w: 240, h: 140 } : sized(s.subject)(id))
  expect<Record<string, Point>>(placeSized(s.subject, tall)).toEqual({
    o1: { x: 0, y: 0 },
    n1: { x: 16, y: 88 },
    n2: { x: 16, y: 252 },
  })
})

test('starts a box nothing leads to 24 below the lowest box', () => {
  const s = session([create('o1', { ...outcome('Placed'), at: { x: 40, y: 300 } })], [create('o2', outcome('Loose'))])
  expect<Record<string, Point>>(place(s.subject)).toEqual({ o2: { x: 0, y: 372 } })
})

test('forgets a position once the box is placed', () => {
  const s = session([create('o1', outcome('Loose'))], [{ type: 'set', path: path('o1.at'), value: { x: 5, y: 5 } }])
  expect<Record<string, Point>>(place(s.subject)).toEqual({})
})
