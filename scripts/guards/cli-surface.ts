import { COMMANDS, ERRORS, HUMAN_ONLY, VERSION } from '@aplat/cli'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Violation } from './guard.ts'

// Three lists of the commands an agent types: the CLI's (packages/cli/src/commands.ts), the CLI table of the
// format, and the ones the aplat skill tells the agent to run. They must name the same commands, the skill passes
// each command only the flags the CLI gives it, and its refusal table names only errors the CLI answers.
const FORMAT = 'docs/format.md'
const SKILL = 'plugin/skills/aplat'
const MINIMUM = /needs aplat (\d+\.\d+\.\d+) or later/

type Row = { command: string; file: string; line: number }
type Use = Row & { flags: string[] }

const flagsOf = (text: string) => [...text.matchAll(/(?:^|[\s[])--([a-z][\w-]*)/g)].map((match) => match[1] ?? '')

/** The flags each command takes: those of its usage in COMMANDS, and `--session`, which every command takes. */
const FLAGS = new Map(Object.entries(COMMANDS).map(([name, [args]]) => [name, new Set([...flagsOf(args), 'session'])]))

/** The commands of the table under "## The CLI" whose header starts with `| Command`. */
function documented(text: string): Row[] {
  const lines = text.split('\n')
  const section = lines.indexOf('## The CLI')
  const header = lines.findIndex((line, index) => index > section && line.startsWith('| Command'))
  if (section < 0 || header < 0) return []
  const end = lines.findIndex((line, index) => index > header && !line.startsWith('|'))
  return lines.slice(header + 2, end < 0 ? undefined : end).flatMap((line, index) => {
    const command = /^\| `aplat (\S+?)[`\s]/.exec(line)?.[1]
    return command ? [{ command, file: FORMAT, line: header + 3 + index }] : []
  })
}

/** The commands a skill file runs, with their flags: a code span that opens with `aplat <command>`, or a line of a code block. */
function used(text: string, file: string): Use[] {
  let fenced = false
  return text.split('\n').flatMap((line, index) => {
    if (line.trimStart().startsWith('```')) fenced = !fenced
    const spans = [...line.matchAll(/`aplat ([^`\s]+)([^`]*)`/g)]
    const run = fenced ? /^\s*aplat (\S+)(.*)$/.exec(line) : null
    return [...spans, ...(run ? [run] : [])].map(([, command = '', rest = '']) => ({
      command,
      flags: flagsOf(rest),
      file,
      line: index + 1,
    }))
  })
}

/** The errors of the skill's refusal table: its rows under a header that starts with `| \`error\``. */
function refusals(text: string, file: string): { error: string; file: string; line: number }[] {
  const lines = text.split('\n')
  const header = lines.findIndex((line) => line.startsWith('| `error`'))
  if (header < 0) return []
  const end = lines.findIndex((line, index) => index > header && !line.startsWith('|'))
  return lines.slice(header + 2, end < 0 ? undefined : end).flatMap((line, index) => {
    const error = /^\| `([^`]+)`/.exec(line)?.[1]
    return error ? [{ error, file, line: header + 3 + index }] : []
  })
}

const newer = (a: string, b: string) => {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number))
  const index = x?.findIndex((part, i) => part !== y?.[i]) ?? -1
  return index >= 0 && (x?.[index] ?? 0) > (y?.[index] ?? 0)
}

const violation = (file: string, message: string, fix: string, line?: number): Violation => ({
  file,
  line,
  rule: 'cli-surface',
  message,
  fix,
})

export function check(root: string): Violation[] {
  const cli = new Set(Object.keys(COMMANDS))
  const table = documented(readFileSync(join(root, FORMAT), 'utf8'))
  const files = readdirSync(join(root, SKILL)).filter((name) => name.endsWith('.md'))
  const texts = files.map((name) => ({ file: `${SKILL}/${name}`, text: readFileSync(join(root, SKILL, name), 'utf8') }))
  const skill = texts.flatMap(({ file, text }) => used(text, file))
  const errors = texts.flatMap(({ file, text }) => refusals(text, file))
  const minimum = MINIMUM.exec(texts.find(({ file }) => file.endsWith('/SKILL.md'))?.text ?? '')?.[1]
  return [
    ...table
      .filter(({ command }) => !cli.has(command))
      .map(({ command, file, line }) =>
        violation(
          file,
          `aplat ${command} is in the CLI table, not in the CLI`,
          'add it to COMMANDS in packages/cli/src/commands.ts, or delete its row',
          line,
        ),
      ),
    ...[...cli]
      .filter((command) => !table.some((row) => row.command === command))
      .map((command) =>
        violation(FORMAT, `aplat ${command} is in the CLI, not in the CLI table`, `add a row for aplat ${command}`),
      ),
    ...skill
      .filter(({ command }) => !cli.has(command))
      .map(({ command, file, line }) =>
        violation(
          file,
          `the skill runs aplat ${command}, which the CLI lacks`,
          `use one of: ${[...cli].join(', ')}`,
          line,
        ),
      ),
    ...skill.flatMap(({ command, flags, file, line }) =>
      flags
        .filter((flag) => FLAGS.get(command)?.has(flag) === false)
        .map((flag) =>
          violation(
            file,
            `the skill passes --${flag} to aplat ${command}, which does not take it`,
            `use a flag COMMANDS in packages/cli/src/commands.ts gives aplat ${command}: ${[...(FLAGS.get(command) ?? [])].map((name) => `--${name}`).join(', ')}`,
            line,
          ),
        ),
    ),
    ...errors
      .filter(({ error }) => !Object.hasOwn(ERRORS, error))
      .map(({ error, file, line }) =>
        violation(
          file,
          `the skill's refusal table names ${error}, an error the CLI never answers`,
          `use the codes of ERRORS in packages/cli/src/errors.ts: ${Object.keys(ERRORS).join(', ')}`,
          line,
        ),
      ),
    ...[...cli]
      .filter((command) => !HUMAN_ONLY.has(command) && !skill.some((use) => use.command === command))
      .map((command) =>
        violation(
          `${SKILL}/SKILL.md`,
          `the skill never runs aplat ${command}`,
          `say in ${SKILL}/SKILL.md when the agent runs aplat ${command}`,
        ),
      ),
    ...(minimum === undefined
      ? [
          violation(
            `${SKILL}/SKILL.md`,
            'the skill names no lowest version of aplat',
            `write "needs aplat ${VERSION} or later" and have the agent run aplat --version first`,
          ),
        ]
      : newer(minimum, VERSION)
        ? [
            violation(
              `${SKILL}/SKILL.md`,
              `the skill needs aplat ${minimum}, the CLI is ${VERSION}`,
              'bump version in packages/cli/package.json, or lower the version the skill needs',
            ),
          ]
        : []),
  ]
}
