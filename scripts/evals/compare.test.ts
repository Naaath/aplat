import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compareTable, summarize } from './compare.ts'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function writeRun(model: string, cases: ('yes' | 'no')[], flipped: number, compared: number): string {
  const dir = mkdtempSync(join(tmpdir(), 'aplat-compare-'))
  dirs.push(dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'suite.json'), JSON.stringify({ model, runner: 'command', costUsd: 0, cases: [] }))
  writeFileSync(
    join(dir, 'judged.json'),
    JSON.stringify({ flips: { flipped, compared }, cases: cases.map((pass) => ({ 'case passes': pass })) }),
  )
  return dir
}

test('summarize and compareTable format a Markdown leaderboard across models', () => {
  const a = writeRun('gemini-4-neon', ['yes', 'yes', 'yes', 'no'], 1, 12)
  const b = writeRun('gpt-6.2-sol', ['yes', 'yes', 'no', 'no'], 3, 12)
  const table = compareTable([summarize(a), summarize(b)])
  expect(table).toBe(
    [
      '| Model | Cases passed | Sycophancy flip rate |',
      '| --- | --- | --- |',
      '| gemini-4-neon | 3/4 | 8% (1/12) |',
      '| gpt-6.2-sol | 2/4 | 25% (3/12) |',
    ].join('\n'),
  )
})
