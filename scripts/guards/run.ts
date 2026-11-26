import { resolve } from 'node:path'
import process from 'node:process'
import * as cliSurface from './cli-surface.ts'
import * as deps from './deps.ts'
import * as docs from './docs.ts'
import * as errors from './errors.ts'
import * as operations from './operations.ts'
import * as suppressions from './suppressions.ts'
import * as verdictNeeds from './verdict-needs.ts'

const GUARDS = [cliSurface, deps, docs, errors, operations, suppressions, verdictNeeds]

const root = resolve(import.meta.dir, '../..')
const violations = GUARDS.flatMap((guard) => guard.check(root))
for (const { file, line, rule, message, fix } of violations) {
  console.log(`${file}${line ? `:${line}` : ''} ${rule} — ${message}. Fix: ${fix}`)
}
if (violations.length) process.exit(1)
