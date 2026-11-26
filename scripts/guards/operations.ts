import { OPERATIONS } from '@aplat/engine'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Violation } from './guard.ts'

// Operations the format already describes and the engine does not implement yet, each with its issue.
const PLANNED: Record<string, number> = { undo: 15, redo: 15 }

const FILE = 'docs/format.md'
const ROW = /^\| `(\w+)` +\| ([^|]+)\|/

/** The rows of the table under "## Requests and operations": each operation, its fields and its line. */
function rows(text: string): { type: string; fields: string[]; line: number }[] {
  const lines = text.split('\n')
  const section = lines.indexOf('## Requests and operations')
  // The table's body starts after its header's separator row.
  const start = lines.findIndex((line, index) => index > section && line.startsWith('| -')) + 1
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  return lines.slice(start, end < 0 ? undefined : end).flatMap((line, index) => {
    const [, type, cell = ''] = ROW.exec(line) ?? []
    if (!type) return []
    return [{ type, fields: [...cell.matchAll(/`(\w+)`/g)].map(([, field = '']) => field), line: start + index + 1 }]
  })
}

export function check(root: string): Violation[] {
  const engine = new Map<string, readonly string[]>(Object.entries(OPERATIONS))
  const documented = rows(readFileSync(join(root, FILE), 'utf8'))
  const violation = (message: string, fix: string, line?: number): Violation => ({
    file: FILE,
    line,
    rule: 'operations',
    message,
    fix,
  })
  const planned = Object.entries(PLANNED)
    .map(([type, issue]) => `${type} (#${issue})`)
    .join(', ')
  return [
    ...documented.flatMap(({ type, fields, line }) => {
      const expected = engine.get(type)
      if (!expected) {
        if (PLANNED[type]) return []
        return [
          violation(
            `${type} is in ${FILE}, not in the engine`,
            `add ${type} to the Op union of packages/engine/src/model.ts, or delete its row; only ${planned} may be planned`,
            line,
          ),
        ]
      }
      if (fields.join(', ') === expected.join(', ')) return []
      return [
        violation(
          `${type} has fields ${fields.join(', ') || 'none'} in ${FILE}, ${expected.join(', ') || 'none'} in the engine`,
          `write the fields of OPERATIONS in packages/engine/src/operations.ts in the table, in that order`,
          line,
        ),
      ]
    }),
    ...Object.keys(PLANNED)
      .filter((type) => engine.has(type))
      .map((type) =>
        violation(
          `${type} is planned and in the engine`,
          `remove ${type} from PLANNED in scripts/guards/operations.ts`,
        ),
      ),
    ...[...engine.keys()]
      .filter((type) => !documented.some((row) => row.type === type))
      .map((type) =>
        violation(`${type} is in the engine, not in ${FILE}`, `add a row for ${type} to "Requests and operations"`),
      ),
  ]
}
