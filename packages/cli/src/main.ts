#!/usr/bin/env bun
// The `aplat` command: docs/format.md, "The CLI". Every command prints one JSON object, `report --markdown` aside.
import { report, type Actor, type Json } from '@aplat/engine'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { canonical, sha256 } from './canonical.ts'
import { ERRORS, malformed, type Refused } from './errors.ts'
import { SLUG, subjectsRoot } from './location.ts'
import { markdown } from './markdown.ts'
import { deepIssue, Ops, tooDeep } from './schema.ts'
import { exists, files, headOf, invariantBroken, lastDone, load, Owner, PRIVATE } from './store.ts'

const USAGE = `aplat <command> <slug> [options]
  new <slug> [--title <t>]                         create a subject
  show <slug>                                      the subject, its version and the last done
  validate <slug>                                  check the log, the snapshot and the invariants
  apply <slug> <ops.json | -> --base <v> [--key <k>] apply operations, from a file or stdin
  report <slug> --round <v> [--markdown]           what the user did in a round
  schema                                           the JSON Schema of the operations apply reads
Options: --session <name> (default: CLAUDE_CODE_SESSION_ID, else "default")`

class Exit extends Error {
  readonly output: unknown
  readonly code: number
  constructor(output: unknown, code: number) {
    super('exit')
    this.output = output
    this.code = code
  }
}

const refuse = (refused: Refused): never => {
  throw new Exit(refused, ERRORS[refused.error])
}
const usage = (detail: string): never => refuse({ error: 'usage', detail, hint: USAGE })

const OPTIONS = {
  title: { type: 'string' },
  session: { type: 'string' },
  base: { type: 'string' },
  key: { type: 'string' },
  round: { type: 'string' },
  markdown: { type: 'boolean' },
} as const

// A bad flag is a usage error, answered like any other once `run` starts.
const { values, positionals, badFlag } = (() => {
  try {
    return { ...parseArgs({ allowPositionals: true, options: OPTIONS }), badFlag: null }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ...parseArgs({ args: [], allowPositionals: true, options: OPTIONS }), badFlag: message }
  }
})()

const [command = '', slug = '', file] = positionals

function integer(name: 'base' | 'round'): number {
  const raw = values[name]
  if (raw === undefined || !/^\d+$/.test(raw)) return usage(`--${name} <v> is required: a version, 0 or more`)
  return Number(raw)
}

function session(): string {
  const name = values.session ?? (process.env.CLAUDE_CODE_SESSION_ID || 'default')
  if (!/^[\w.-]{1,128}$/.test(name))
    return usage(`the session ${JSON.stringify(name)} is not letters, digits, ., _ or -`)
  return name
}

function subjectDir(): string {
  if (!SLUG.test(slug)) return usage(`the slug ${JSON.stringify(slug)} is not lowercase letters, digits and -`)
  return join(subjectsRoot(), slug)
}

function existing(): string {
  const dir = subjectDir()
  if (exists(dir)) return dir
  return refuse({ error: 'no-such-subject', detail: { slug, path: dir }, hint: `Run aplat new ${slug} first.` })
}

// One `aplat apply` holds the lock for one call: wait for it, then answer `locked` ("On start", step 1).
function withOwner<T>(dir: string, use: (owner: Owner) => T): T {
  const deadline = Date.now() + Number(process.env.APLAT_LOCK_WAIT_MS ?? 2000)
  for (;;) {
    const started = Owner.start(dir, slug)
    if (started.ok) {
      try {
        return use(started.owner)
      } finally {
        started.owner.close()
      }
    }
    if (started.refused.error !== 'locked' || Date.now() >= deadline) return refuse(started.refused)
    Bun.sleepSync(20)
  }
}

function loaded(dir: string) {
  const read = load(dir)
  return read.ok ? read : refuse(read.refused)
}

// docs/format.md, "Idempotency": a retry after a lost answer has the same base and head, so the same key.
const defaultKey = (name: string, body: { base: number; head: number; ops: Json }) =>
  sha256(`${slug}\n${name}\n${canonical(body)}`)

function readOps(): Json {
  if (file === undefined) return usage('apply needs a file of operations, or - for stdin')
  let text: string
  try {
    text = readFileSync(file === '-' ? 0 : file, 'utf8')
  } catch (error) {
    return usage(`cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`)
  }
  let ops: Json
  try {
    ops = JSON.parse(text)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return refuse(malformed({ reason: 'malformed', issues: [{ at: '', problem: message }] }, slug, 0))
  }
  // The default key hashes the operations before the owner parses them: refuse what would overflow the hash.
  const deep = tooDeep(ops)
  return deep === null ? ops : refuse(malformed({ reason: 'malformed', issues: [deepIssue(`ops.${deep}`)] }, slug, 0))
}

function apply(): unknown {
  const dir = existing()
  const base = integer('base')
  const ops = readOps()
  const name = session()
  const actor: Actor = `agent:${name}`
  return withOwner(dir, (owner) => {
    const head = headOf(owner.entries, actor, base)
    const key = values.key ?? defaultKey(name, { base, head, ops })
    const answer = owner.handle(actor, { key, base, head, ops })
    if (!answer.ok) return refuse(answer.refused)
    return { ...answer.entry, ...(answer.replayed ? { replayed: true } : {}), warnings: answer.warnings }
  })
}

function create(): unknown {
  const dir = subjectDir()
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try {
    writeFileSync(files(dir).log, '', { flag: 'wx', mode: PRIVATE })
  } catch {
    return refuse({
      error: 'exists',
      detail: { slug, path: dir },
      hint: `Open it with aplat show ${slug}, or pick another slug.`,
    })
  }
  const title = values.title
  return withOwner(dir, (owner) => {
    if (title) {
      const body = { base: 0, head: 0, ops: [{ type: 'set', path: 'title', value: title }] }
      const answer = owner.handle(`agent:${session()}`, { key: defaultKey(session(), body), ...body })
      if (!answer.ok) return refuse(answer.refused)
    }
    return { slug, path: dir, version: owner.subject.version }
  })
}

function run(): unknown {
  if (badFlag) return usage(badFlag)
  switch (command) {
    case 'new':
      return create()
    case 'show': {
      const { subject, log } = loaded(existing())
      return { version: subject.version, subject, lastDone: lastDone(log) }
    }
    case 'validate': {
      const { subject } = loaded(existing())
      const breach = invariantBroken(subject, slug)
      return breach ? refuse(breach) : { version: subject.version }
    }
    case 'apply':
      return apply()
    case 'report': {
      const { subject, log } = loaded(existing())
      const answer = report(log, integer('round'))
      if (!answer.ok) {
        const last = lastDone(log)
        return refuse({
          error: 'not-a-round',
          detail: answer.detail,
          hint: last
            ? `The last round ends at ${last}: run aplat report ${slug} --round ${last}.`
            : 'No round is closed yet: wait for the user to click Done.',
        })
      }
      if (values.markdown) throw new Exit(markdown(answer.report, subject), 0)
      return answer.report
    }
    case 'schema':
      return z.toJSONSchema(Ops, { io: 'input' })
    default:
      return usage(command ? `unknown command ${command}` : 'no command')
  }
}

// An unexpected error leaves its stack in a crash file next to the subject, and nowhere else (no telemetry).
function crash(error: unknown): Exit {
  const at = SLUG.test(slug) && exists(join(subjectsRoot(), slug)) ? join(subjectsRoot(), slug) : tmpdir()
  const crashFile = join(at, `crash-${new Date().toISOString().replaceAll(':', '-')}.txt`)
  const stack = error instanceof Error ? (error.stack ?? error.message) : String(error)
  writeFileSync(crashFile, `aplat ${process.argv.slice(2).join(' ')}\n\n${stack}\n`, { mode: PRIVATE })
  const message = error instanceof Error ? error.message : String(error)
  return new Exit(
    {
      error: 'internal',
      detail: { message, file: crashFile },
      hint: `aplat failed unexpectedly; the stack is in ${crashFile}.`,
    },
    ERRORS.internal,
  )
}

let exit: Exit
try {
  exit = new Exit(run(), 0)
} catch (error) {
  exit = error instanceof Exit ? error : crash(error)
}
process.stdout.write(typeof exit.output === 'string' ? exit.output : `${JSON.stringify(exit.output)}\n`)
process.exitCode = exit.code
