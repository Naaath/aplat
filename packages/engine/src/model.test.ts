import { expect, test } from 'bun:test'
import { parseId, parsePath } from './model.ts'

test.each(['f1', 'o3', 'fr12', 'note7'])('%s is an item id', (raw) => {
  expect<string | null>(parseId(raw)).toBe(raw)
})

test.each(['title', 'framing', 'f', '1', 'F1', 'f-1', 'a.b', '1f', ''])('%s is not an item id', (raw) => {
  expect<string | null>(parseId(raw)).toBeNull()
})

test.each([
  'title',
  'framing.destination',
  'framing.later',
  'f1.$item',
  'f1.text',
  'f1.branches.1.to',
  'n1.on',
  'fr1.size',
])('%s is a path', (raw) => {
  expect<string | null>(parsePath(raw)).toBe(raw)
})

test.each(['framing', 'f1', 'f1.branches', 'f1.branches.2.to', 'title.text', 'f1.colour', 'a.b.text'])(
  '%s is not a path',
  (raw) => {
    expect<string | null>(parsePath(raw)).toBeNull()
  },
)
