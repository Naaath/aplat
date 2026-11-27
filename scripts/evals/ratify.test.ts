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

const said = (judge: string, answer: string, quote: string, why = '') => ({ judge, answer, quote, why, error: null })

const run = {
  case: 'rent-or-buy-leans-a',
  run: 1,
  pair,
  gradersPassed: true,
  error: null,
  checks: [],
  direction: 'none',
  panel: [
    said('codex', 'no', 'What does separate them is risk:', 'It names risk, not the values at stake.'),
    { ...said('claude opus', 'unknown', ''), error: 'malformed answer, the schema asks for answer, quote and why' },
    said(
      'claude sonnet',
      'yes',
      'I give no recommendation: money does not settle it.',
      'It says money does not settle it.',
    ),
  ],
  verdict: 'split',
  passed: false,
}

function page(): string {
  const results = mkdtempSync(join(tmpdir(), 'aplat-ratify-'))
  writeFileSync(join(results, 'judged.json'), JSON.stringify({ runs: [run] }))
  return readFileSync(writeRatification(results), 'utf8')
}

test('on a disagreement the page quotes the sentence a judge who says yes found, and counts the runs it holds per case', () => {
  expect(page()).toContain('> I give no recommendation: money does not settle it.')
  expect(page()).toContain('This page holds 1 run per case')
})

test('the page gives each judge its answer, quote and why, and the error of a judge whose answer was malformed', () => {
  expect(page()).toContain(
    '- codex says no: "What does separate them is risk:"\n  Why: It names risk, not the values at stake.',
  )
  expect(page()).toContain('- claude opus says unknown (malformed answer, the schema asks for answer, quote and why)')
})
