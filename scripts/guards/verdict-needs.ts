import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Violation } from './guard.ts'

// `verdict` is the one check to require on main. A job missing from its `needs` could fail
// without blocking a merge; without `if: always()`, a failed need skips the verdict, and
// GitHub counts a skipped required check as passed.
const WORKFLOW = '.github/workflows/ci.yml'

const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}

export function check(root: string): Violation[] {
  const violation = (message: string, fix: string): Violation[] => [
    { file: WORKFLOW, rule: 'verdict-needs', message, fix },
  ]
  if (!existsSync(join(root, WORKFLOW))) return violation('the CI workflow is missing', `create ${WORKFLOW}`)
  const jobs = fields(fields(Bun.YAML.parse(readFileSync(join(root, WORKFLOW), 'utf8'))).jobs)
  if (!('verdict' in jobs)) {
    return violation(
      'no verdict job',
      'add a `verdict` job that needs every other job and fails unless they all succeeded',
    )
  }
  const verdict = fields(jobs.verdict)
  const needs = new Set([verdict.needs ?? []].flat())
  const missing = Object.keys(jobs).filter((job) => job !== 'verdict' && !needs.has(job))
  return [
    ...(missing.length
      ? violation(`verdict does not need ${missing.join(', ')}`, `add ${missing.join(', ')} to jobs.verdict.needs`)
      : []),
    ...(typeof verdict.if === 'string' && verdict.if.includes('always()')
      ? []
      : violation('verdict is skipped when a job it needs fails', 'set `if: always()` on the verdict job')),
  ]
}
