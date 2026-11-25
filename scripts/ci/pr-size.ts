import { execFileSync } from 'node:child_process'
import process from 'node:process'

// `mise run pr-size <base>`: warn, without failing, when the diff against <base> changes more
// than MAX_LINES lines, bun.lock aside. A small PR gets a real review. CI passes HEAD^1, the
// base side of the pull request's merge commit; locally, pass origin/main.
const MAX_LINES = 400

const base = process.argv[2]
if (!base) {
  console.error('usage: mise run pr-size <base>   # e.g. origin/main')
  process.exit(2)
}

const numstat = execFileSync('git', ['diff', '--numstat', `${base}...HEAD`, '--', '.', ':(exclude)bun.lock'], {
  encoding: 'utf8',
})
// A binary file shows `-` for both counts: it adds nothing to read.
const changed = numstat
  .split('\n')
  .filter(Boolean)
  .reduce((sum, row) => {
    const [added = '', deleted = ''] = row.split('\t')
    return sum + (Number(added) || 0) + (Number(deleted) || 0)
  }, 0)

if (changed > MAX_LINES) {
  console.log(
    `::warning title=Large PR::${changed} changed lines (bun.lock aside), above ${MAX_LINES}. Split it: one behaviour change per PR, refactors apart.`,
  )
} else {
  console.log(`${changed} changed lines (bun.lock aside), within ${MAX_LINES}.`)
}
