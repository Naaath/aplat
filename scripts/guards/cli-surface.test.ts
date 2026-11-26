import { VERSION } from '@aplat/cli'
import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { check } from './cli-surface.ts'

const fixture = (name: string) => join(import.meta.dir, 'fixtures/cli-surface', name)

test('flags a command the CLI table, the CLI and the skill do not all name, a flag or an error the CLI lacks, and a version it lacks', () => {
  expect(check(fixture('bad')).map(({ file, line, message }) => `${file}:${line ?? ''} ${message}`)).toEqual([
    'docs/format.md:14 aplat stale is in the CLI table, not in the CLI',
    'docs/format.md: aplat close is in the CLI, not in the CLI table',
    'plugin/skills/aplat/SKILL.md:6 the skill runs aplat check, which the CLI lacks',
    'plugin/skills/aplat/SKILL.md:9 the skill passes --since to aplat apply, which does not take it',
    'plugin/skills/aplat/SKILL.md:12 the skill passes --cursor to aplat wait, which does not take it',
    "plugin/skills/aplat/SKILL.md:18 the skill's refusal table names not-found, an error the CLI never answers",
    'plugin/skills/aplat/SKILL.md: the skill never runs aplat validate',
    `plugin/skills/aplat/SKILL.md: the skill needs aplat 9.0.0, the CLI is ${VERSION}`,
  ])
})

test('reads only the commands and flags a skill runs, not the word aplat in its prose or its JSON', () => {
  expect(check(fixture('good'))).toEqual([])
})
