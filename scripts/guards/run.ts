import { resolve } from 'node:path'
import process from 'node:process'
import * as deps from './deps.ts'
import * as docs from './docs.ts'
import * as suppressions from './suppressions.ts'
import * as verdictNeeds from './verdict-needs.ts'

// `mise run guards`: every guard on the repository, one line per violation, exit 1 on any.
// A new guard is a module exporting `check(root)`, listed here, with its fitness test.
const GUARDS = [deps, docs, suppressions, verdictNeeds]

const root = resolve(import.meta.dir, '../..')
const violations = GUARDS.flatMap((guard) => guard.check(root))
for (const { file, line, rule, message, fix } of violations) {
  console.log(`${file}${line ? `:${line}` : ''} ${rule} — ${message}. Fix: ${fix}`)
}
if (violations.length) process.exit(1)
