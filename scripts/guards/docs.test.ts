import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { check } from './docs.ts'

const fixture = (name: string) => join(import.meta.dir, 'fixtures/docs', name)

test('flags dead links, dead anchors, dead paths, dead guard markers and an AGENTS.md over 200 lines', () => {
  expect(check(fixture('bad')).map(({ file, line, message }) => `${file}:${line} ${message}`)).toEqual([
    'AGENTS.md:201 204 lines, the ceiling is 200',
    'AGENTS.md:3 dead link docs/missing.md',
    'AGENTS.md:3 dead anchor docs/standards.md#rules',
    'AGENTS.md:3 dead anchor #nowhere',
    'AGENTS.md:3 malformed link docs/standards.md#100%',
    'AGENTS.md:3 dead path `docs/gone.md`',
    'docs/standards.md:3 guard scripts/guards/missing.ts does not exist',
  ])
})

test('accepts live paths, heading anchors, ends of paths, ignored files, templates, URLs and code blocks', () => {
  expect(check(fixture('good'))).toEqual([])
})
