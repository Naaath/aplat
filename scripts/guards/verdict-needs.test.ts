import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { check } from './verdict-needs.ts'

const fixture = (name: string) => join(import.meta.dir, 'fixtures/verdict-needs', name)
const messages = (name: string) => check(fixture(name)).map(({ message }) => message)

test('flags a job missing from the verdict needs and a verdict that a failure would skip', () => {
  expect(messages('bad')).toEqual(['verdict does not need e2e', 'verdict is skipped when a job it needs fails'])
})

test('flags a workflow without a verdict job', () => {
  expect(messages('missing')).toEqual(['no verdict job'])
})

test('accepts a verdict that always runs and needs every job', () => {
  expect(check(fixture('good'))).toEqual([])
})
