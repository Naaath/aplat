import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isConventional, TYPES } from './pr-title.ts'

test('accepts type(scope): summary, Dependabot titles included', () => {
  expect(isConventional('chore(repo): code where deterministic, prose where judgment; stricter lint')).toBe(true)
  expect(isConventional('chore(ci): Bump jdx/mise-action from 5.2.9 to 5.2.10 in the actions group')).toBe(true)
})

test('rejects a title without a scope, with an unknown type or without a summary', () => {
  expect(isConventional('chore: tidy')).toBe(false)
  expect(isConventional('feature(ui): drag a box')).toBe(false)
  expect(isConventional('fix(ui):')).toBe(false)
  expect(isConventional('Update README.md')).toBe(false)
})

test('docs/standards/git.md lists the same types as the check', () => {
  const git = readFileSync(join(import.meta.dir, '../../docs/standards/git.md'), 'utf8')
  const line = git.split('\n').find((row) => row.includes('`type(scope): summary`')) ?? ''
  expect([...line.matchAll(/`([a-z]+)`/g)].map(([, type]) => type)).toEqual(TYPES)
})
