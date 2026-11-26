#!/usr/bin/env bun
// The `aplat` command: docs/format.md, "The CLI". Every command prints one JSON object, `report --markdown` aside.
import { report, type Actor, type Json } from '@aplat/engine'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { canonical, sha256 } from './canonical.ts'
import { ERRORS, isErrorCode, malformed, type Refused } from './errors.ts'
import { tryLock, unlock } from './flock.ts'
import { SLUG, subjectsRoot } from './location.ts'
import { markdown } from './markdown.ts'
import { deepIssue, Ops, SESSION, tooDeep } from './schema.ts'
import { serve } from './server.ts'
import {
  answered,
  closesRound,
  exists,
  files,
  headOf,
  invariantBroken,
  lastDone,
  load,
  Owner,
  PRIVATE,
} from './store.ts'

const USAGE = `aplat <command> <slug> [options]
  new <slug> [--title <t>]                           create a subject
  show <slug>                                        the subject, its version and the last done
  validate <slug>                                    check the log, the snapshot and the invariants
  open <slug>                                        start the owner and open the page
  apply <slug> <ops.json | -> --base <v> [--key <k>] apply operations, from a file or stdin
  wait <slug> --after <cursor> [--timeout <s>]       wait for the user's next Done
  report <slug> --round <v> [--markdown]             what the user did in a round
  close <slug>                                       stop the owner
  schema                                             the JSON Schema of the operations apply reads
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
  after: { type: 'string' },
  timeout: { type: 'string' },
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

// The longest `aplat` waits for another command's lock ("On start", step 1).
const LOCK_WAIT = Number(process.env.APLAT_LOCK_WAIT_MS ?? 2000)

function integer(name: 'base' | 'round' | 'after'): number {
  const raw = values[name]
  if (raw === undefined || !/^\d+$/.test(raw)) return usage(`--${name} <v> is required: a version, 0 or more`)
  return Number(raw)
}

function session(): string {
  const name = values.session ?? (process.env.CLAUDE_CODE_SESSION_ID || 'default')
  if (!SESSION.test(name)) return usage(`the session ${JSON.stringify(name)} is not letters, digits, ., _ or -`)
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

function loaded(dir: string) {
  const read = load(dir)
  return read.ok ? read : refuse(read.refused)
}

// `<slug>/server.json`, written by the server once it listens.
const Running = z.strictObject({ pid: z.number(), port: z.number(), pageToken: z.string(), agentToken: z.string() })
type Running = z.output<typeof Running>

function serverFile(dir: string): Running | null {
  try {
    return Running.parse(JSON.parse(readFileSync(files(dir).server, 'utf8')))
  } catch {
    return null
  }
}

const urlOf = (server: Running) => `http://127.0.0.1:${server.port}/#token=${server.pageToken}`

const noOwner = (why: string): never =>
  refuse({ error: 'no-owner', detail: { slug }, hint: `${why}: run aplat open ${slug}, then try again.` })

/**
 * Runs `attempt` until it answers something other than `undefined`, for as long as the lock wait lasts
 * ("On start", step 1), then answers `locked`.
 */
async function patiently<T>(attempt: () => T | undefined, deadline = Date.now() + LOCK_WAIT): Promise<Awaited<T>> {
  const answer = await Promise.resolve(attempt())
  if (answer !== undefined) return answer
  if (Date.now() >= deadline) {
    return refuse({ error: 'locked', detail: { slug }, hint: `Another aplat command holds ${slug}: try again.` })
  }
  await Bun.sleep(20)
  return patiently(attempt, deadline)
}

/**
 * Who owns the subject: nobody (`null`), or the server of `server.json`. A lock held without a server is one
 * `aplat apply` at work, or a server starting: wait for it, then answer `locked`.
 */
async function findServer(dir: string): Promise<Running | null> {
  return patiently(() => {
    const lock = tryLock(files(dir).lock)
    if (lock === null) return serverFile(dir) ?? undefined
    unlock(lock)
    return null
  })
}

/** Becomes the owner for one call when nobody owns the subject, else sends the request to its server. */
async function owned(dir: string, local: (owner: Owner) => unknown, remote: (server: Running) => Promise<unknown>) {
  return patiently(() => {
    const started = Owner.start(dir, slug)
    if (started.ok) {
      try {
        return local(started.owner)
      } finally {
        started.owner.close()
      }
    }
    if (started.refused.error !== 'locked') return refuse(started.refused)
    const server = serverFile(dir)
    return server ? remote(server) : undefined
  })
}

/** A request to the server as the agent; an answer that is not an entry is printed as the refusal it is. */
async function call(server: Running, path: string, { body, signal }: { body?: unknown; signal?: AbortSignal } = {}) {
  let response: Response
  try {
    response = await fetch(`http://127.0.0.1:${server.port}${path}`, {
      method: body === undefined && path !== '/close' ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${server.agentToken}`,
        'x-aplat-session': session(),
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      return refuse({ error: 'timeout', detail: { slug }, hint: 'No Done came in time: wait again, or longer.' })
    }
    return noOwner(`The owner of ${slug} does not answer`)
  }
  const answer: unknown = await response.json().catch(() => null)
  if (response.ok) return answer
  return refuse(refusalIn(answer) ?? noOwner(`The owner of ${slug} answered ${response.status}`))
}

const Refusal = z.object({ error: z.string(), detail: z.json().default(null), hint: z.string().default('') })

/** The refusal a server or `aplat serve` printed, if that is what `answer` is. */
function refusalIn(answer: unknown): Refused | null {
  const parsed = Refusal.safeParse(answer)
  if (!parsed.success) return null
  const { error, detail, hint } = parsed.data
  return isErrorCode(error) ? { error, detail, hint } : null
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

function apply(): Promise<unknown> {
  const dir = existing()
  const base = integer('base')
  const ops = readOps()
  const name = session()
  const actor: Actor = `agent:${name}`
  const head = headOf(loaded(dir).log, actor, base)
  const request = { key: values.key ?? defaultKey(name, { base, head, ops }), base, head, ops }
  return owned(
    dir,
    (owner) => {
      const answer = owner.handle(actor, request)
      return answer.ok ? answered(answer) : refuse(answer.refused)
    },
    (server) => call(server, '/ops', { body: request }),
  )
}

function create(): Promise<unknown> {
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
  const local = (owner: Owner) => {
    if (title) {
      const body = { base: 0, head: 0, ops: [{ type: 'set', path: 'title', value: title }] }
      const answer = owner.handle(`agent:${session()}`, { key: defaultKey(session(), body), ...body })
      if (!answer.ok) return refuse(answer.refused)
    }
    return { slug, path: dir, version: owner.subject.version }
  }
  return owned(dir, local, () =>
    refuse({ error: 'exists', detail: { slug, path: dir }, hint: `Use aplat show ${slug}.` }),
  )
}

// The page aplat serves: the UI package's build.
const PAGE = join(dirname(Bun.resolveSync('@aplat/ui/package.json', import.meta.dir)), 'dist')

/** Opens the page in the browser, where there is one to open. `APLAT_NO_BROWSER=1` keeps it closed. */
function browse(url: string): void {
  if (process.env.APLAT_NO_BROWSER) return
  const graphical = process.env.DISPLAY || process.env.WAYLAND_DISPLAY
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'linux' && graphical ? 'xdg-open' : null
  if (!opener) return
  const child = spawn(opener, [url], { detached: true, stdio: 'ignore' })
  child.on('error', () => {})
  child.unref()
}

/** Starts `aplat serve` in the background and reads its first line: `{ url, port }`, or why it could not start. */
async function startServer(): Promise<unknown> {
  const child = spawn(process.execPath, [import.meta.path, 'serve', slug], {
    detached: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  let text = ''
  for await (const chunk of child.stdout) {
    text += String(chunk)
    if (text.includes('\n')) break
  }
  child.stdout.destroy()
  child.unref()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`aplat serve printed ${JSON.stringify(text)}`)
  }
}

const Opened = z.strictObject({ url: z.string(), port: z.number() })

async function open(): Promise<unknown> {
  const dir = existing()
  return patiently(async () => {
    const server = await findServer(dir)
    if (server) return { url: urlOf(server), port: server.port }
    const started = await startServer()
    const opened = Opened.safeParse(started)
    if (opened.success) {
      browse(opened.data.url)
      return opened.data
    }
    const refused = refusalIn(started)
    if (!refused) throw new Error(`aplat serve printed ${JSON.stringify(started)}`)
    // Another `aplat open` won the lock: try again to find its server.
    return refused.error === 'locked' ? undefined : refuse(refused)
  })
}

/** The owner in the background: `aplat open` runs it and reads its first line. */
function background(): unknown {
  const dir = existing()
  const started = Owner.start(dir, slug)
  if (!started.ok) return refuse(started.refused)
  const tokens = { page: randomBytes(32).toString('hex'), agent: randomBytes(32).toString('hex') }
  const listening = serve({
    dir,
    slug,
    owner: started.owner,
    tokens,
    page: PAGE,
    closed: () => process.exit(0),
    crashed: (error) => crashFile(error),
  })
  const port = Number(listening.port)
  rmSync(files(dir).server, { force: true })
  const running: Running = { pid: process.pid, port, pageToken: tokens.page, agentToken: tokens.agent }
  writeFileSync(files(dir).server, JSON.stringify(running), { mode: 0o600 })
  return { url: urlOf(running), port }
}

async function wait(): Promise<unknown> {
  const dir = existing()
  const cursor = integer('after')
  const seconds = values.timeout === undefined ? undefined : Number(values.timeout)
  if (seconds !== undefined && !(seconds > 0)) return usage('--timeout <s> is a number of seconds, more than 0')
  const done = loaded(dir).log.find((entry) => entry.v > cursor && closesRound(entry))
  if (done) return { done: done.v }
  const server = await findServer(dir)
  if (!server) return noOwner(`No owner runs ${slug}, so nobody can click Done`)
  return call(server, `/done?after=${cursor}`, { signal: seconds ? AbortSignal.timeout(seconds * 1000) : undefined })
}

async function close(): Promise<unknown> {
  const server = await findServer(existing())
  if (!server) return noOwner(`No owner runs ${slug}`)
  return call(server, '/close')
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
    case 'open':
      return open()
    case 'apply':
      return apply()
    case 'wait':
      return wait()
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
    case 'close':
      return close()
    case 'serve':
      return background()
    case 'schema':
      return z.toJSONSchema(Ops, { io: 'input' })
    default:
      return usage(command ? `unknown command ${command}` : 'no command')
  }
}

// An unexpected error leaves its stack in a crash file next to the subject, and nowhere else (no telemetry).
function crashFile(error: unknown): string {
  const at = SLUG.test(slug) && exists(join(subjectsRoot(), slug)) ? join(subjectsRoot(), slug) : tmpdir()
  const path = join(at, `crash-${new Date().toISOString().replaceAll(':', '-')}.txt`)
  const stack = error instanceof Error ? (error.stack ?? error.message) : String(error)
  writeFileSync(path, `aplat ${process.argv.slice(2).join(' ')}\n\n${stack}\n`, { mode: PRIVATE })
  return path
}

function crash(error: unknown): Exit {
  const path = crashFile(error)
  const message = error instanceof Error ? error.message : String(error)
  const hint = `aplat failed unexpectedly; the stack is in ${path}.`
  return new Exit({ error: 'internal', detail: { message, file: path }, hint }, ERRORS.internal)
}

let exit: Exit
try {
  exit = new Exit(await run(), 0)
} catch (error) {
  exit = error instanceof Exit ? error : crash(error)
}
process.stdout.write(typeof exit.output === 'string' ? exit.output : `${JSON.stringify(exit.output)}\n`)
process.exitCode = exit.code
