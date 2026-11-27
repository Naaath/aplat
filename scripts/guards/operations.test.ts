import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { check } from './operations.ts'

const fixture = (name: string) => join(import.meta.dir, 'fixtures/operations', name)

test('flags every row of the operations table that differs from the engine, with its fix', () => {
  expect(check(fixture('bad')).map(({ line, message }) => `${line ?? ''} ${message}`)).toEqual([
    '7 create has fields item in docs/format.md, id, item in the engine',
    '13 rename is in docs/format.md, not in the engine',
    ' reopen is in the engine, not in docs/format.md',
    ' redo is in the engine, not in docs/format.md',
  ])
})

test('accepts a table equal to the engine', () => {
  expect(check(fixture('good'))).toEqual([])
})
