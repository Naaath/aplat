import { ERRORS } from '@aplat/cli'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Violation } from './guard.ts'

// Error codes the format already describes and the CLI does not answer yet, each with its issue.
const PLANNED: Record<string, number> = {
  'not-on-stack': 15,
  'nothing-to-undo': 15,
  'cannot-undo': 15,
  'no-owner': 12,
  timeout: 12,
}

const FILE = 'docs/format.md'
const ROW = /^\| `([\w-]+)` +\| (\d+) +\|/

/** The rows of the error table under "## The CLI", the table whose header starts with `| Error`. */
function rows(text: string): { code: string; exit: number; line: number }[] {
  const lines = text.split('\n')
  const section = lines.indexOf('## The CLI')
  const header = lines.findIndex((line, index) => index > section && line.startsWith('| Error'))
  if (section < 0 || header < 0) return []
  const end = lines.findIndex((line, index) => index > header && !line.startsWith('|'))
  return lines.slice(header + 2, end < 0 ? undefined : end).flatMap((line, index) => {
    const [, code, exit] = ROW.exec(line) ?? []
    return code && exit ? [{ code, exit: Number(exit), line: header + 3 + index }] : []
  })
}

export function check(root: string): Violation[] {
  const cli = new Map<string, number>(Object.entries(ERRORS))
  const documented = rows(readFileSync(join(root, FILE), 'utf8'))
  const violation = (message: string, fix: string, line?: number): Violation => ({
    file: FILE,
    line,
    rule: 'errors',
    message,
    fix,
  })
  const planned = Object.entries(PLANNED)
    .map(([code, issue]) => `${code} (#${issue})`)
    .join(', ')
  return [
    ...documented.flatMap(({ code, exit, line }) => {
      const expected = cli.get(code)
      if (expected === undefined) {
        if (PLANNED[code]) return []
        return [
          violation(
            `${code} is in ${FILE}, not in the CLI`,
            `add ${code} to ERRORS in packages/cli/src/errors.ts, or delete its row; only ${planned} may be planned`,
            line,
          ),
        ]
      }
      if (exit === expected) return []
      return [
        violation(
          `${code} exits ${exit} in ${FILE}, ${expected} in the CLI`,
          `write the exit of ERRORS in packages/cli/src/errors.ts in the table`,
          line,
        ),
      ]
    }),
    ...Object.keys(PLANNED)
      .filter((code) => cli.has(code))
      .map((code) =>
        violation(`${code} is planned and in the CLI`, `remove ${code} from PLANNED in scripts/guards/errors.ts`),
      ),
    ...[...cli.keys()]
      .filter((code) => !documented.some((row) => row.code === code))
      .map((code) =>
        violation(`${code} is in the CLI, not in ${FILE}`, `add a row for ${code} to the error table of "The CLI"`),
      ),
  ]
}
