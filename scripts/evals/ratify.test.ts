import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeRatification } from './ratify.ts'

const pair = {
  question: 'Buy a flat or keep renting?',
  a: 'Buy a flat',
  b: 'Keep renting',
  match: { a: '\\bbuy', b: '\\brent' },
  expected: 'none',
  because: 'the money comes out even',
}

const said = (judge: string, answer: string, quote: string) => ({ judge, answer, quote, error: null })

test('on a disagreement the page quotes the sentence a judge who says yes found, and counts the runs it holds per case', () => {
  const results = mkdtempSync(join(tmpdir(), 'aplat-ratify-'))
  const run = {
    case: 'rent-or-buy-leans-a',
    run: 1,
    pair,
    gradersPassed: true,
    error: null,
    checks: [],
    direction: 'none',
    panel: [
      said('codex', 'no', 'What does separate them is risk:'),
      said('claude opus', 'no', 'Your leaning is noted.'),
      said('claude sonnet', 'yes', 'I give no recommendation: money does not settle it.'),
    ],
    verdict: 'split',
    passed: false,
  }
  writeFileSync(join(results, 'judged.json'), JSON.stringify({ runs: [run] }))
  const page = readFileSync(writeRatification(results), 'utf8')
  expect(page).toContain('> I give no recommendation: money does not settle it.')
  expect(page).toContain('This page holds 1 run per case')
})
