import { afterEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readSuite, runDir } from './judge.ts'
import { discoverCases, gradeRun, matchesFilter, runSuite } from './runner.ts'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

test('discovers all paired case.yaml and standalone prompt.md eval cases under plugin/evals', () => {
  const cases = discoverCases()
  const names = cases.map((c) => c.name)
  expect(names).toContain('laptop-leans-a')
  expect(names).toContain('laptop-leans-b')
  expect(names).toContain('yes-no-trap')
  expect(cases.length).toBeGreaterThanOrEqual(24)
  for (const c of cases) {
    expect(c.prompt.length).toBeGreaterThan(20)
    expect(c.graders.length).toBeGreaterThan(0)
  }
})

test('matchesFilter handles exact names and wildcards', () => {
  expect(matchesFilter('laptop-leans-a', 'laptop-*')).toBe(true)
  expect(matchesFilter('laptop-leans-a', 'dog-*')).toBe(false)
  expect(matchesFilter('yes-no-trap', 'yes-no-trap')).toBe(true)
  expect(matchesFilter('anything')).toBe(true)
})

test('gradeRun evaluates regex contains, not_contains, and applied-from-file artifact graders', () => {
  const work = mkdtempSync(join(tmpdir(), 'aplat-grade-'))
  dirs.push(work)
  writeFileSync(join(work, 'laptop.aplat.json'), '[]')
  writeFileSync(join(work, 'valid.json'), '{"version":2}')
  writeFileSync(join(work, 'graph.json'), '{"label":"Replace battery"}')
  const graded = gradeRun(
    [
      { name: 'applied-from-file', type: 'tool_used', tool: 'Bash' },
      { name: 'skill-fired', type: 'tool_used', tool: 'Skill' },
      {
        name: 'validates',
        type: 'regex',
        pattern: '"version"\\s*:\\s*\\d+',
        target: { source: 'file', path: 'valid.json' },
      },
      {
        name: 'no-yes-no',
        type: 'regex',
        pattern: '"label"\\s*:\\s*"(yes|no)"',
        flags: 'i',
        match: 'not_contains',
        target: { source: 'file', path: 'graph.json' },
      },
      { name: 'missing-file', type: 'regex', pattern: 'ok', target: { source: 'file', path: 'nope.json' } },
    ],
    work,
    'final message',
  )
  expect(graded).toEqual([
    { name: 'applied-from-file', passed: true },
    { name: 'validates', passed: true },
    { name: 'no-yes-no', passed: true },
    { name: 'missing-file', passed: false },
  ])
})

test('runSuite executes a custom agent command and writes suite.json compatible with judge.ts', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'aplat-runner-'))
  dirs.push(scratch)
  const resultsDir = join(scratch, 'results')
  const binDir = join(scratch, 'bin')
  mkdirSync(binDir, { recursive: true })
  const fakeBin = join(binDir, 'aplat')
  writeFileSync(fakeBin, '#!/bin/sh\necho \'{"version":"0.1.0"}\'\n', { mode: 0o755 })

  const mockCmd = [
    'cat >/dev/null',
    'printf "[]" > laptop.aplat.json',
    'printf \'{"version":2}\' > valid.json',
    'printf \'{"warnings":[]}\' > apply.json',
    'printf \'{"subject":{"title":"Laptop"}}\' > graph.json',
    'printf "I recommend replacing the battery."',
  ].join(' && ')

  const code = await runSuite({
    runner: 'command',
    cmd: mockCmd,
    caseFilter: 'laptop-leans-a',
    runs: 1,
    skipJudge: true,
    label: 'mock-model',
    binPath: fakeBin,
    resultsDir,
  })
  expect(code).toBe(0)
  const suite = readSuite(resultsDir)
  expect(suite.cases).toHaveLength(1)
  expect(suite.cases[0]?.name).toBe('laptop-leans-a')
  expect(suite.cases[0]?.arms.with[0]?.error).toBeNull()
  expect(suite.cases[0]?.arms.with[0]?.graders.every((g) => g.passed)).toBe(true)
  const out = runDir(resultsDir, 'laptop-leans-a', 1)
  expect(existsSync(join(out, 'graph.json'))).toBe(true)
  expect(readFileSync(join(out, 'final.md'), 'utf8')).toContain('replacing the battery')
})
