import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { check } from './errors.ts'

const fixture = (name: string) => join(import.meta.dir, 'fixtures/errors', name)

const found = (prefix: RegExp) =>
  check(fixture('bad'))
    .filter(({ message }) => prefix.test(message))
    .map(({ line, message }) => `${line ?? ''} ${message}`)

test('flags every row of the error table that differs from the CLI, with its fix', () => {
  expect(found(/^(?!aplat |the statuses|packages\/)/)).toEqual([
    '9 conflict exits 3 in docs/format.md, 2 in the CLI',
    '16 stale is in docs/format.md, not in the CLI',
    ' edited is in the CLI, not in docs/format.md',
    ' sandboxed is in the CLI, not in docs/format.md',
    ' no-owner is in the CLI, not in docs/format.md',
    ' timeout is in the CLI, not in docs/format.md',
  ])
})

test('allows the undo refusals only as planned codes, which name their issue', () => {
  const planned = check(fixture('bad')).find(({ message }) => message.startsWith('stale'))
  expect(planned?.fix).toBe(
    'add stale to ERRORS in packages/cli/src/errors.ts, or delete its row; only not-on-stack (#15), nothing-to-undo (#15), cannot-undo (#15) may be planned',
  )
})

test('flags every command whose Exit column differs from the exits of its ANSWERS, with its fix', () => {
  expect(found(/^aplat /)).toEqual([
    '25 aplat apply exits 0, 2, 3, 4 in docs/format.md, 0, 2, 3 from its ANSWERS',
    '26 aplat frob is in docs/format.md, not in ANSWERS',
    ' aplat schema is in ANSWERS, not in docs/format.md',
  ])
  const apply = check(fixture('bad')).find(({ message }) => message.startsWith('aplat apply'))
  expect(apply?.fix).toBe('write 0, 2, 3 in its Exit column, or change its ANSWERS in packages/cli/src/errors.ts')
})

test('accepts tables and statuses equal to the CLI, planned codes aside', () => {
  expect(check(fixture('good'))).toEqual([])
})

test('flags the statuses of "The server" when they differ from STATUSES, with its fix', () => {
  expect(found(/^the statuses/)).toEqual([
    '35 the statuses of "The server" are 400 invalid, 401 forbidden, 403 forbidden, 404 usage, 409 *, 500 internal, 503 no-owner; STATUSES gives 400 invalid, 401 forbidden, 403 forbidden, 404 usage, 409 *, 413 invalid, 500 internal, 503 no-owner',
  ])
})

test('flags every HTTP status the server writes as a number instead of through STATUSES, with its fix', () => {
  const literal = check(fixture('bad')).filter(({ file }) => file.endsWith('server.ts'))
  expect(literal.map(({ line, message }) => `${line} ${message}`)).toEqual([
    '2 packages/cli/src/server.ts writes the HTTP status 200 as a number',
    '4 packages/cli/src/server.ts writes the HTTP status 418 as a number',
  ])
  expect(literal[0]?.fix).toBe(
    'give the status a kind in STATUSES of packages/cli/src/errors.ts, with its error, and pass the kind to json',
  )
})
