import { ANSWERS, ERRORS, STATUSES } from '@aplat/cli'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Violation } from './guard.ts'

// Error codes the format already describes and the CLI does not answer yet, each with its issue.
const PLANNED: Record<string, number> = {
  'not-on-stack': 15,
  'nothing-to-undo': 15,
  'cannot-undo': 15,
}

const FILE = 'docs/format.md'

type Row = { cells: string[]; line: number }

/** The rows of the first table under "## The CLI" whose header starts with `header`, split into trimmed cells. */
function table(text: string, header: string): Row[] {
  const lines = text.split('\n')
  const section = lines.indexOf('## The CLI')
  const start = lines.findIndex((line, index) => index > section && line.startsWith(`| ${header}`))
  if (section < 0 || start < 0) return []
  const end = lines.findIndex((line, index) => index > start && !line.startsWith('|'))
  return lines.slice(start + 2, end < 0 ? undefined : end).map((line, index) => ({
    // A cell may hold `\|`, as the apply row's `<ops.json \| ->` does.
    cells: line
      .replaceAll('\\|', '\0')
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim()),
    line: start + 3 + index,
  }))
}

// The bullet of "The server" that lists the status of every answer that is not a success.
const STATUS_BULLET = '- Every answer that is not a success is'

/** Each `<status> <error>` the bullet names, `*` for a status it gives no error, as STATUSES holds them. */
function statuses(text: string): { pairs: string[]; line: number } | null {
  const lines = text.split('\n')
  const section = lines.indexOf('## The server')
  const index = lines.findIndex((line, at) => at > section && line.startsWith(STATUS_BULLET))
  if (section < 0 || index < 0) return null
  const pairs = [...(lines[index] ?? '').matchAll(/\b(\d{3})\b(?: `([\w-]+)`)?/g)].map(
    ([, status, error]) => `${status} ${error ?? '*'}`,
  )
  return { pairs: pairs.toSorted(), line: index + 1 }
}

const SERVER = 'packages/cli/src/server.ts'

/** Each line of the server's code that writes an HTTP status as a number, as `{ line, status }`. */
function literalStatuses(text: string): { line: number; status: string }[] {
  return text.split('\n').flatMap((line, index) => {
    if (/^\s*\*/.test(line)) return []
    const status = /(?<![\w.])[1-5]\d\d(?![\w.])/.exec(line.replace(/\/\/.*$/, ''))?.[0]
    return status ? [{ line: index + 1, status }] : []
  })
}

const exitsOf = (codes: readonly (keyof typeof ERRORS)[]) =>
  [...new Set([0, ...codes.map((code) => ERRORS[code])])].filter((exit) => exit !== 1).toSorted((a, b) => a - b)

export function check(root: string): Violation[] {
  const cli = new Map<string, number>(Object.entries(ERRORS))
  const text = readFileSync(join(root, FILE), 'utf8')
  const documented = table(text, 'Error').flatMap(({ cells: [code = '', exit = ''], line }) => {
    const name = /^`([\w-]+)`$/.exec(code)?.[1]
    return name ? [{ code: name, exit: Number(exit), line }] : []
  })
  const commands = table(text, 'Command').flatMap(({ cells, line }) => {
    const name = /^`aplat ([\w-]+)/.exec(cells[0] ?? '')?.[1]
    const exits = (cells.at(-1) ?? '').split(',').map((exit) => Number(exit.trim()))
    return name ? [{ name, exits, line }] : []
  })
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
  const http = statuses(text)
  const coded = Object.values(STATUSES)
    .map(({ status, error }) => `${status} ${error ?? '*'}`)
    .toSorted()
  return [
    ...literalStatuses(readFileSync(join(root, SERVER), 'utf8')).map(({ line, status }) => ({
      file: SERVER,
      line,
      rule: 'errors',
      message: `${SERVER} writes the HTTP status ${status} as a number`,
      fix: 'give the status a kind in STATUSES of packages/cli/src/errors.ts, with its error, and pass the kind to json',
    })),
    ...(http === null
      ? [
          violation(
            `"The server" has no bullet starting "${STATUS_BULLET}"`,
            'list every status there, as STATUSES does',
          ),
        ]
      : http.pairs.join(', ') === coded.join(', ')
        ? []
        : [
            violation(
              `the statuses of "The server" are ${http.pairs.join(', ')}; STATUSES gives ${coded.join(', ')}`,
              'name each status of STATUSES in packages/cli/src/errors.ts with its error, as 401 `forbidden`',
              http.line,
            ),
          ]),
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
    ...commands.flatMap(({ name, exits, line }) => {
      const answers = ANSWERS[name]
      if (!answers) {
        return [
          violation(
            `aplat ${name} is in ${FILE}, not in ANSWERS`,
            `add ${name} to ANSWERS in packages/cli/src/errors.ts, or delete its row`,
            line,
          ),
        ]
      }
      const expected = exitsOf(answers)
      if (expected.join(', ') === exits.join(', ')) return []
      return [
        violation(
          `aplat ${name} exits ${exits.join(', ')} in ${FILE}, ${expected.join(', ')} from its ANSWERS`,
          `write ${expected.join(', ')} in its Exit column, or change its ANSWERS in packages/cli/src/errors.ts`,
          line,
        ),
      ]
    }),
    ...Object.keys(ANSWERS)
      .filter((name) => !commands.some((row) => row.name === name))
      .map((name) =>
        violation(
          `aplat ${name} is in ANSWERS, not in ${FILE}`,
          `add a row for aplat ${name} to the command table of "The CLI"`,
        ),
      ),
  ]
}
