import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { check } from './suppressions.ts'

const fixture = (name: string) => join(import.meta.dir, 'fixtures/suppressions', name)

// The fixture lines hold the comments; spelled out here, they would trip the guard on this file.
test('flags every comment that silences the linter or the type checker', () => {
  expect(check(fixture('bad')).map(({ file, line }) => `${file}:${line}`)).toEqual([
    'silenced.ts:1',
    'silenced.ts:3',
    'silenced.ts:5',
    'silenced.ts:7',
    'unchecked.tsx:1',
  ])
})

test('ignores source without suppressions and prose that names them', () => {
  expect(check(fixture('good'))).toEqual([])
})
