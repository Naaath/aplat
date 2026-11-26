// The Stop hook (.claude/hooks/stop-check.sh), run in a scratch git repository with a fake `mise` that counts its
// calls and answers green or red as the test says.
import { afterEach, expect, test } from 'bun:test'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'

const HOOK = join(import.meta.dir, '../../.claude/hooks/stop-check.sh')
const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function project() {
  const root = mkdtempSync(join(tmpdir(), 'aplat-stop-check-'))
  made.push(root)
  const repo = join(root, 'repo')
  const bin = join(root, 'bin')
  const calls = join(root, 'calls')
  const verdict = join(root, 'verdict')
  mkdirSync(bin)
  writeFileSync(calls, '')
  writeFileSync(verdict, '0')
  writeFileSync(
    join(bin, 'mise'),
    `#!/bin/sh\necho "$*" >> '${calls}'\nseq 1 50 | sed 's/^/check line /'\nexit $(cat '${verdict}')\n`,
  )
  chmodSync(join(bin, 'mise'), 0o755)
  const env = { ...process.env, HOME: root, PATH: `${bin}:${process.env.PATH}`, CLAUDE_PROJECT_DIR: repo }
  const git = (...args: string[]) =>
    Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo, env })
  Bun.spawnSync(['git', 'init', '-q', repo], { env })
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  writeFileSync(join(repo, '.gitignore'), 'ignored/\n')
  git('add', '.')
  git('commit', '-qm', 'first')
  return {
    repo,
    git,
    calls: () => readFileSync(calls, 'utf8').split('\n').filter(Boolean).length,
    red: () => writeFileSync(verdict, '1'),
    stop(input = { stop_hook_active: false }) {
      const run = Bun.spawnSync(['sh', HOOK], { cwd: root, env, stdin: Buffer.from(JSON.stringify(input)) })
      return { code: run.exitCode, stderr: run.stderr.toString(), stdout: run.stdout.toString() }
    },
  }
}

test('a green check ends the turn silently, and an unchanged turn ends without running it again', () => {
  const p = project()
  expect(p.stop()).toEqual({ code: 0, stderr: '', stdout: '' })
  expect(p.calls()).toBe(1)
  expect(p.stop()).toEqual({ code: 0, stderr: '', stdout: '' })
  expect(p.calls()).toBe(1)
})

test('a changed tracked file, a new untracked file or a commit runs the check again; an ignored file does not', () => {
  const p = project()
  p.stop()
  writeFileSync(join(p.repo, 'a.txt'), 'two\n')
  p.stop()
  expect(p.calls()).toBe(2)
  writeFileSync(join(p.repo, 'b.txt'), 'new\n')
  p.stop()
  expect(p.calls()).toBe(3)
  writeFileSync(join(p.repo, 'b.txt'), 'edited\n')
  p.stop()
  expect(p.calls()).toBe(4)
  p.git('add', '.')
  p.git('commit', '-qm', 'second')
  p.stop()
  expect(p.calls()).toBe(5)
  mkdirSync(join(p.repo, 'ignored'))
  writeFileSync(join(p.repo, 'ignored', 'build.js'), 'x\n')
  p.stop()
  expect(p.calls()).toBe(5)
})

test('a red check keeps the agent working with the last lines on stderr, and runs again at the next stop', () => {
  const p = project()
  p.red()
  const run = p.stop()
  expect(run.code).toBe(2)
  expect(run.stderr).toStartWith('mise run check is red')
  expect(run.stderr).toContain('check line 50')
  expect(run.stderr).not.toContain('check line 10\n')
  p.stop()
  expect(p.calls()).toBe(2)
})

test('a red check lets the turn end when Claude Code already continues because of this hook', () => {
  const p = project()
  p.red()
  expect(p.stop({ stop_hook_active: true }).code).toBe(0)
})
