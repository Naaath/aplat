import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { check } from './errors.ts'

const fixture = (name: string) => join(import.meta.dir, 'fixtures/errors', name)

test('flags every row of the error table that differs from the CLI, with its fix', () => {
  expect(check(fixture('bad')).map(({ line, message }) => `${line ?? ''} ${message}`)).toEqual([
    '9 conflict exits 3 in docs/format.md, 2 in the CLI',
    '16 stale is in docs/format.md, not in the CLI',
    ' edited is in the CLI, not in docs/format.md',
  ])
})

test('allows the undo refusals and the server answers only as planned codes, which name their issue', () => {
  const planned = check(fixture('bad')).find(({ message }) => message.startsWith('stale'))
  expect(planned?.fix).toBe(
    'add stale to ERRORS in packages/cli/src/errors.ts, or delete its row; only not-on-stack (#15), nothing-to-undo (#15), cannot-undo (#15), no-owner (#12), timeout (#12) may be planned',
  )
})

test('accepts a table equal to the CLI, planned codes aside', () => {
  expect(check(fixture('good'))).toEqual([])
})
