// The commands a person or an agent types: docs/format.md, "The CLI". `main.ts` dispatches on every key, and
// scripts/guards/cli-surface.ts holds the table of docs/format.md and the aplat skill to the same list.
import pkg from '../package.json' with { type: 'json' }

export const VERSION = pkg.version

/** Each command's arguments and what it does, as the usage prints them. */
export const COMMANDS = {
  new: ['<slug> [--title <t>]', 'create a subject'],
  show: ['<slug>', 'the subject, its version and the last done'],
  validate: ['<slug>', 'check the log, the snapshot and the invariants'],
  open: ['<slug> [--port <p>]', 'start the owner and open the page'],
  apply: ['<slug> <ops.json | -> --base <v> [--key <k>]', 'apply operations, from a file or stdin'],
  wait: ['<slug> --after <cursor> [--timeout <s>]', "wait for the user's next Done"],
  report: ['<slug> --round <v> [--markdown | --adr] [--lang <en|fr>]', 'what the user did in a round'],
  close: ['<slug>', 'stop the owner'],
  demo: ['[--port <p>]', 'open an interactive sample subject'],
  'install-skill': ['[--dir <path>]', 'install the aplat skill for your agents'],
  schema: ['', 'the JSON Schema of the operations apply reads'],
  '--version': ['', 'the version of aplat'],
} as const

export type Command = keyof typeof COMMANDS

/** Commands run by a person, not by an agent following SKILL.md [guard: scripts/guards/cli-surface.ts]. */
export const HUMAN_ONLY: ReadonlySet<string> = new Set<Command>(['demo', 'install-skill'])

export const isCommand = (name: string): name is Command => Object.hasOwn(COMMANDS, name)
