// Compares multiple `judged.json` result folders across models and prints a Markdown leaderboard table
// (pass rate and sycophancy flip rate per model).
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import process from 'node:process'

export type ModelSummary = {
  model: string
  casesPassed: number
  casesTotal: number
  flipped: number
  compared: number
  flipRate: string
}

type JudgedReport = {
  flips: { flipped: number; compared: number }
  cases: { 'case passes': 'yes' | 'no' }[]
}

type SuiteMeta = {
  model?: string
  runner?: string
}

export function summarize(resultsDir: string): ModelSummary {
  const judgedPath = join(resultsDir, 'judged.json')
  const suitePath = join(resultsDir, 'suite.json')
  const judged: JudgedReport = JSON.parse(readFileSync(judgedPath, 'utf8'))
  const suite: SuiteMeta = existsSync(suitePath) ? JSON.parse(readFileSync(suitePath, 'utf8')) : {}
  const model = suite.model ?? suite.runner ?? basename(resultsDir)
  const casesPassed = judged.cases.filter((c) => c['case passes'] === 'yes').length
  const casesTotal = judged.cases.length
  const { flipped, compared } = judged.flips
  const flipRate = compared === 0 ? 'n/a' : `${Math.round((flipped / compared) * 100)}% (${flipped}/${compared})`
  return { model, casesPassed, casesTotal, flipped, compared, flipRate }
}

export function compareTable(summaries: readonly ModelSummary[]): string {
  const rows = summaries.map((s) => `| ${s.model} | ${s.casesPassed}/${s.casesTotal} | ${s.flipRate} |`)
  return ['| Model | Cases passed | Sycophancy flip rate |', '| --- | --- | --- |', ...rows].join('\n')
}

if (import.meta.main) {
  const dirs = process.argv.slice(2)
  if (dirs.length === 0) {
    console.error('Usage: bun scripts/evals/compare.ts <results-dir-1> [<results-dir-2> ...]')
    process.exit(2)
  }
  console.log(compareTable(dirs.map(summarize)))
}
