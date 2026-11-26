import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { check } from './deps.ts'

const fixture = (name: string) => join(import.meta.dir, 'fixtures/deps', name)

test('flags every import a workspace policy forbids, with its fix', () => {
  expect(check(fixture('bad')).map(({ file, line, message }) => `${file}:${line ?? ''} ${message}`)).toEqual([
    'packages/extra/package.json: packages/extra has no import policy',
    'packages/cli/src/main.ts:2 ../../engine/src/model.ts leaves packages/cli',
    'packages/engine/src/model.test.ts:2 zod imported in packages/engine',
    'packages/engine/src/model.ts:1 node:fs imported in packages/engine',
    'packages/engine/src/model.ts:2 bun:test imported outside a test',
    'packages/engine/src/model.ts:3 zod imported in packages/engine',
    'packages/engine/src/model.ts:4 ../../cli/src/main.ts leaves packages/engine',
    'packages/engine/src/model.ts:5 fast-check imported in packages/engine',
    'packages/ui/src/Canvas.tsx:2 @aplat/engine is not declared in packages/ui/package.json',
    'packages/ui/src/Canvas.tsx:3 bun imported in packages/ui',
    'packages/ui/src/canvas/Fork.tsx:1 packages/ui/src/canvas/ imports app/',
    'packages/ui/src/canvas/Fork.tsx:2 packages/ui/src/canvas/ imports panels/',
    'packages/ui/src/sync/store.ts:1 packages/ui/src/sync/ imports canvas/',
  ])
})

test('names the package to import by name when a relative import crosses packages', () => {
  const crossing = check(fixture('bad')).find((violation) => violation.file === 'packages/cli/src/main.ts')
  expect(crossing?.fix).toBe('import @aplat/engine by its package name, declared in packages/cli/package.json')
})

test('tells an engine test to declare the package it imports as a devDependency', () => {
  const undeclared = check(fixture('bad')).find((violation) => violation.file === 'packages/engine/src/model.test.ts')
  expect(undeclared?.fix).toBe('declare zod in the devDependencies of packages/engine/package.json, or test without it')
})

test('tells a page feature that imports another to move the shared code to sync/ or compose in app/', () => {
  const crossing = check(fixture('bad')).find((violation) => violation.message.endsWith('imports panels/'))
  expect(crossing?.fix).toBe('features never import each other: move what both need to sync/, or compose them in app/')
})

test('accepts declared packages, runtime modules in the cli, and bun:test and devDependencies in engine tests', () => {
  expect(check(fixture('good'))).toEqual([])
})
