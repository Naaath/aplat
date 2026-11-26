import { expect, test } from 'bun:test'
import type { Point } from './model.ts'
import { place } from './place.ts'
import { create, FILING, fork, outcome, path, session } from './testing.ts'

test('places an unplaced subject from its top: branches one column right, annotations below, nothing overlapping', () => {
  expect<Record<string, Point>>(place(session(FILING).subject)).toEqual({
    f1: { x: 0, y: 0 },
    o3: { x: 290, y: 76 },
    f2: { x: 290, y: 0 },
    o4: { x: 580, y: 0 },
    o5: { x: 580, y: 76 },
    n1: { x: 20, y: 76 },
    d1: { x: 20, y: 152 },
  })
})

test('places only the unplaced boxes, around those already on the canvas', () => {
  const s = session([
    create('o1', { ...outcome('Already there'), at: { x: 290, y: 0 } }),
    create('o2', outcome('New')),
    create('f1', fork('Leave alone?', 'o2', 'o1', { at: { x: 0, y: 0 } })),
  ])
  expect<Record<string, Point>>(place(s.subject)).toEqual({ o2: { x: 290, y: 76 } })
})

test('a box less than 200 across and 76 up or down pushes the spot down; one 200 across does not', () => {
  const s = session([
    create('o1', { ...outcome('Close'), at: { x: 489, y: 75 } }),
    create('o3', { ...outcome('Just clear'), at: { x: 90, y: 152 } }),
    create('o2', outcome('New')),
    create('f1', fork('Leave alone?', 'o2', null, { at: { x: 0, y: 0 } })),
  ])
  expect<Record<string, Point>>(place(s.subject)).toEqual({ o2: { x: 290, y: 152 } })
})

test('starts a box nothing leads to below the lowest box', () => {
  const s = session([create('o1', { ...outcome('Placed'), at: { x: 40, y: 300 } })], [create('o2', outcome('Loose'))])
  expect<Record<string, Point>>(place(s.subject)).toEqual({ o2: { x: 0, y: 376 } })
})

test('forgets a position once the box is placed', () => {
  const s = session([create('o1', outcome('Loose'))], [{ type: 'set', path: path('o1.at'), value: { x: 5, y: 5 } }])
  expect<Record<string, Point>>(place(s.subject)).toEqual({})
})
