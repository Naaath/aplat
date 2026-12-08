#!/usr/bin/env bun
// The `aplat` command: docs/format.md, "The CLI". Every command prints one JSON object, `report --markdown` aside.
import { closes, replay, report, type Actor, type Json } from '@aplat/engine'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { canonical, sha256 } from './canonical.ts'
import { COMMANDS, isCommand, VERSION } from './commands.ts'
import { DEMO_OPS, DEMO_SLUG, DEMO_TITLE } from './demo.ts'
import { embedded } from './embedded.ts'
import { ERRORS, isErrorCode, malformed, type Refused, sandboxed } from './errors.ts'
import { tryLock, unlock } from './flock.ts'
import { installSkill } from './install-skill.ts'
import { SLUG, subjectsRoot } from './location.ts'
import { adr, markdown } from './markdown.ts'
import { deepIssue, Ops, SESSION, Stored, tooDeep } from './schema.ts'
import { serve } from './server.ts'
import { answered, exists, files, headOf, invariantBroken, lastDone, load, Owner, PRIVATE } from './store.ts'

const USAGE = [
  'aplat <command> <slug> [options]',
  ...Object.entries(COMMANDS).map(([name, [args, what]]) => `  ${`${name} ${args}`.padEnd(51)}${what}`),
  'Options: --session <name> (default: APLAT_SESSION, CLAUDE_CODE_SESSION_ID, CODEX_SESSION_ID, else "default")',
].join('\n')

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
  port: { type: 'string' },
  dir: { type: 'string' },
  lang: { type: 'string' },
  markdown: { type: 'boolean' },
  adr: { type: 'boolean' },
  version: { type: 'boolean' },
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

// Claude Code's sandbox sets SANDBOX_RUNTIME=1 in each command it holds, and leaves it out of one that
// `excludedCommands` lets out (measured on Claude Code 2.1.326; its docs name no such variable).
const SANDBOXED = process.env.SANDBOX_RUNTIME === '1'

// The longest `aplat` waits for another command's lock ("On start", step 1).
const LOCK_WAIT = Number(process.env.APLAT_LOCK_WAIT_MS ?? 2000)

// The longest a probe of server.json's port may take: a port that hangs is not an owner.
const PROBE_WAIT = 1000

function integer(name: 'base' | 'round' | 'after'): number {
  const raw = values[name]
  if (raw === undefined || !/^\d+$/.test(raw)) return usage(`--${name} <v> is required: a version, 0 or more`)
  return Number(raw)
}

function session(): string {
  const name =
    values.session ??
    (process.env.APLAT_SESSION || process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_SESSION_ID || 'default')
  if (!SESSION.test(name)) return usage(`the session ${JSON.stringify(name)} is not letters, digits, ., _ or -`)
  return name
}

function requestedPort(): number {
  const raw = values.port ?? process.env.APLAT_PORT
  if (raw === undefined || raw === '') return 0
  if (!/^\d+$/.test(raw) || Number(raw) > 65535) return usage('--port <p> is a port number, 0 to 65535')
  return Number(raw)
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

// What each route answers when it succeeds ("The server"). Anything else is not this subject's owner.
const Probed = z.strictObject({
  slug: z.string(),
  version: z.number().int().nonnegative(),
  subject: z.looseObject({ version: z.number() }),
})
const Entry = Stored.extend({ replayed: z.literal(true).optional(), warnings: z.array(z.json()) })
const Done = z.strictObject({ done: z.number().int().positive() })
const Closed = z.strictObject({ closed: z.literal(true), snapshot: z.string().optional() })

/** An answer as it came back, `null` when the connection failed, `timeout` when `signal` ran out. */
type Sent = { status: number; json: unknown; text: string } | null | 'timeout'

/**
 * A request to the server as the agent, its token in the header. A `held` request waits as long as the server holds
 * it: Bun's fetch would otherwise drop it once idle past its own limit, `BUN_CONFIG_HTTP_IDLE_TIMEOUT` (360 s
 * measured by default on Bun 1.4.5).
 */
async function send(
  server: Running,
  path: string,
  { body, signal, held = false }: { body?: unknown; signal?: AbortSignal; held?: boolean } = {},
) {
  let status: number
  let text: string
  try {
    const response = await fetch(`http://127.0.0.1:${server.port}${path}`, {
      method: body === undefined && path !== '/close' ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${server.agentToken}`,
        'x-aplat-session': session(),
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      timeout: !held,
    })
    status = response.status
    text = await response.text()
  } catch (error) {
    return error instanceof DOMException && error.name === 'TimeoutError' ? 'timeout' : null
  }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    json = undefined
  }
  const sent: Sent = { status, json, text }
  return sent
}

/**
 * Who owns the subject now: nobody (`null`), the server of `server.json` once a probe with its token answers as an
 * owner does, or `undefined` while neither holds: a short command holds the lock, a server starts or stops, or
 * `server.json` is stale and its port refuses, hangs or belongs to another program.
 */
async function serverNow(dir: string): Promise<Running | null | undefined> {
  const lock = tryLock(files(dir).lock)
  if (lock !== null) {
    unlock(lock)
    return null
  }
  const server = serverFile(dir)
  if (!server) return undefined
  const probe = await send(server, '/subject', { signal: AbortSignal.timeout(PROBE_WAIT) })
  return typeof probe === 'object' && probe?.status === 200 && Probed.safeParse(probe.json).success ? server : undefined
}

/**
 * What a probed server answered, as the command prints it: the answer of the route's `shape`, or the refusal it
 * sent. `undefined` asks for another attempt: the connection broke, or the owner is closing (503), so the next
 * owner takes the request. A held route (`/done`) ends with `no-owner` instead. Anything else from a server that
 * passed the probe is a bug, answered `internal`.
 */
function answerOf(sent: Sent, shape: z.ZodType, held = false): unknown {
  if (sent === 'timeout') {
    return refuse({ error: 'timeout', detail: { slug }, hint: 'No Done came in time: wait again, or longer.' })
  }
  if (sent === null) return held ? noOwner(`The owner of ${slug} stopped`) : undefined
  if (sent.status < 300 && shape.safeParse(sent.json).success) return sent.json
  const refused = sent.status >= 400 ? refusalIn(sent.json) : null
  if (refused?.error === 'no-owner' && !held) return undefined
  if (refused) return refuse(refused)
  throw new Error(`the owner of ${slug} answered ${sent.status}: ${sent.text.slice(0, 200)}`)
}

/** Becomes the owner for one call when nobody owns the subject, else sends the request to its server. */
async function owned(dir: string, local: (owner: Owner) => unknown, remote: (server: Running) => Promise<unknown>) {
  return patiently(async () => {
    const started = Owner.start(dir, slug)
    if (started.ok) {
      try {
        return local(started.owner)
      } finally {
        started.owner.close()
      }
    }
    if (started.refused.error !== 'locked') return refuse(started.refused)
    const server = await serverNow(dir)
    return server ? remote(server) : undefined
  })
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
    async (server) => {
      const answer = answerOf(await send(server, '/ops', { body: request }), Entry)
      if (answer === undefined) return undefined
      const { v, key } = Entry.parse(answer)
      return loaded(dir).log[v - 1]?.key === key ? answer : belied(server, `entry ${v}, which ${files(dir).log} lacks`)
    },
  )
}

/**
 * Refuses an answer of a probed server that the subject's files belie: a program that took a dead owner's port could
 * pass the probe, then answer an entry it never wrote, a Done nobody clicked or a close that never ran.
 */
const belied = (server: Running, claim: string): never =>
  refuse({
    error: 'internal',
    detail: { port: server.port, claim },
    hint: `The program on port ${server.port} answered ${claim}: it is not the owner of ${slug}, and nothing was done. Stop it, then try again.`,
  })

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

// The page aplat serves: embedded assets in a compiled binary, else the UI package's build on disk.
const pageAssets = (): string | ReadonlyMap<string, string> =>
  embedded()?.page ?? join(dirname(Bun.resolveSync('@aplat/ui/package.json', import.meta.dir)), 'dist')

/**
 * Opens the page in the browser, where there is one to open. `APLAT_NO_BROWSER=1` keeps it closed. Any local user
 * can read a process's arguments, so the opener gets a file that only this user reads and that leads to the URL:
 * the token stays out of every process list. The file goes with `server.json` when the owner stops.
 */
function browse(dir: string, url: string): void {
  if (process.env.APLAT_NO_BROWSER) return
  const graphical = process.env.DISPLAY || process.env.WAYLAND_DISPLAY
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'linux' && graphical ? 'xdg-open' : null
  if (!opener) return
  const page = `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${url}"><title>aplat</title>\n`
  writeFileSync(files(dir).opener, page, { mode: PRIVATE })
  const child = spawn(opener, [files(dir).opener], { detached: true, stdio: 'ignore' })
  child.on('error', () => {})
  child.unref()
}

/** Starts `aplat serve` in the background and reads its first line: `{ url, port }`, or why it could not start. */
async function startServer(targetSlug: string, port: number): Promise<unknown> {
  const compiled = import.meta.path.startsWith('/$bunfs/')
  const args = [
    ...(compiled ? [] : [import.meta.path]),
    'serve',
    targetSlug,
    ...(port > 0 ? ['--port', String(port)] : []),
  ]
  const child = spawn(process.execPath, args, {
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

async function openSubject(targetSlug: string, dir: string): Promise<{ url: string; port: number }> {
  // The sandbox gives the command a network of its own: a server started there answers nobody else.
  if (SANDBOXED) return refuse(sandboxed({ slug: targetSlug }))
  const port = requestedPort()
  const opened = await patiently(async () => {
    const server = await serverNow(dir)
    if (server) return { url: urlOf(server), port: server.port }
    if (server === undefined) return undefined
    const started = await startServer(targetSlug, port)
    const parsed = Opened.safeParse(started)
    if (parsed.success) {
      browse(dir, parsed.data.url)
      return parsed.data
    }
    const refused = refusalIn(started)
    if (!refused) throw new Error(`aplat serve printed ${JSON.stringify(started)}`)
    // Another `aplat open` won the lock: try again to find its server.
    return refused.error === 'locked' ? undefined : refuse(refused)
  })
  return Opened.parse(opened)
}

function open(): Promise<unknown> {
  if (SANDBOXED) return refuse(sandboxed({ slug }))
  requestedPort()
  return openSubject(slug, existing())
}

async function demo(): Promise<unknown> {
  if (SANDBOXED) return refuse(sandboxed({ slug: DEMO_SLUG }))
  requestedPort()
  const dir = join(subjectsRoot(), DEMO_SLUG)
  if (!exists(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    try {
      writeFileSync(files(dir).log, '', { flag: 'wx', mode: PRIVATE })
      await owned(
        dir,
        (owner) => {
          const titleBody = { base: 0, head: 0, ops: [{ type: 'set', path: 'title', value: DEMO_TITLE }] }
          const first = owner.handle('agent:demo', { key: defaultKey('demo', titleBody), ...titleBody })
          if (!first.ok) return refuse(first.refused)
          const opsBody = { base: 1, head: 1, ops: DEMO_OPS }
          const second = owner.handle('agent:demo', { key: defaultKey('demo', opsBody), ...opsBody })
          if (!second.ok) return refuse(second.refused)
          return null
        },
        () => Promise.resolve(null),
      )
    } catch {
      // Another process created `demo` concurrently; open it below.
    }
  }
  const opened = await openSubject(DEMO_SLUG, dir)
  return { slug: DEMO_SLUG, ...opened }
}

/** The owner in the background, as `aplat serve`: `aplat open` runs it and reads its first line. Internal. */
function background(): unknown {
  const dir = existing()
  const started = Owner.start(dir, slug)
  if (!started.ok) return refuse(started.refused)
  const tokens = { page: randomBytes(32).toString('hex'), agent: randomBytes(32).toString('hex') }
  const listening = serve({
    slug,
    owner: started.owner,
    tokens,
    page: pageAssets(),
    port: requestedPort(),
    closed: () => process.exit(0),
    crashed: (error) => crashFile(error),
  })
  const port = Number(listening.port)
  const running: Running = { pid: process.pid, port, pageToken: tokens.page, agentToken: tokens.agent }
  writeFileSync(files(dir).server, JSON.stringify(running), { mode: PRIVATE })
  return { url: urlOf(running), port }
}

async function wait(): Promise<unknown> {
  const dir = existing()
  const cursor = integer('after')
  const seconds = values.timeout === undefined ? undefined : Number(values.timeout)
  if (seconds !== undefined && !(seconds > 0)) return usage('--timeout <s> is a number of seconds, more than 0')
  const done = loaded(dir).log.find((entry) => entry.v > cursor && closes(entry))
  if (done) return { done: done.v }
  const signal = seconds ? AbortSignal.timeout(seconds * 1000) : undefined
  return patiently(async () => {
    const server = await serverNow(dir)
    if (server === null) return noOwner(`No owner runs ${slug}, so nobody can click Done`)
    if (server === undefined) return undefined
    // A held route answers its shape or throws.
    const answer = Done.parse(answerOf(await send(server, `/done?after=${cursor}`, { signal, held: true }), Done, true))
    const entry = loaded(dir).log[answer.done - 1]
    if (answer.done > cursor && entry && closes(entry)) return answer
    return belied(server, `a Done at entry ${answer.done}, which ${files(dir).log} does not hold`)
  })
}

async function close(): Promise<unknown> {
  const dir = existing()
  return patiently(async () => {
    const server = await serverNow(dir)
    if (server === null) return noOwner(`No owner runs ${slug}`)
    if (server === undefined) return undefined
    const answer = answerOf(await send(server, '/close'), Closed)
    // An owner removes server.json before it answers; the next owner's file holds other tokens.
    if (answer === undefined || serverFile(dir)?.agentToken !== server.agentToken) return answer
    return belied(server, `closed, while ${files(dir).server} still names it`)
  })
}

function run(): unknown {
  if (badFlag) return usage(badFlag)
  // `serve` is the owner `aplat open` starts in the background; nobody types it.
  const name = values.version ? '--version' : command === 'serve' || isCommand(command) ? command : null
  if (name === null) return usage(command ? `unknown command ${command}` : 'no command')
  switch (name) {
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
      if (values.markdown && values.adr) return usage('choose either --markdown or --adr, not both')
      const lang = values.lang ?? 'en'
      if (lang !== 'en' && lang !== 'fr') return usage('--lang <en|fr> must be en or fr')
      const { subject, log } = loaded(existing())
      const round = integer('round')
      const answer = report(log, round)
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
      if (values.markdown) throw new Exit(markdown(answer.report, subject, lang), 0)
      if (values.adr) throw new Exit(adr(replay(log.slice(0, round)), round, lang), 0)
      return answer.report
    }
    case 'close':
      return close()
    case 'demo':
      return demo()
    case 'install-skill':
      return installSkill(values.dir)
    case 'serve':
      return background()
    case 'schema':
      return z.toJSONSchema(Ops, { io: 'input' })
    case '--version':
      break
  }
  return { version: VERSION }
}

// An unexpected error leaves its stack in a crash file next to the subject, and nowhere else (no telemetry).
function crashFile(error: unknown): string {
  const at = SLUG.test(slug) && exists(join(subjectsRoot(), slug)) ? join(subjectsRoot(), slug) : tmpdir()
  const path = join(at, `crash-${new Date().toISOString().replaceAll(':', '-')}.txt`)
  const stack = error instanceof Error ? (error.stack ?? error.message) : String(error)
  writeFileSync(path, `aplat ${process.argv.slice(2).join(' ')}\n\n${stack}\n`, { mode: PRIVATE })
  return path
}

/**
 * A write to the subjects' folder that the sandbox refused: EROFS where it mounts the folder read-only, EACCES or EPERM
 * where it denies the write. `null` for any other error.
 */
function heldBySandbox(error: unknown): Exit | null {
  if (!SANDBOXED || !(error instanceof Error)) return null
  const { code, path } = error as NodeJS.ErrnoException
  if (!['EROFS', 'EACCES', 'EPERM'].includes(code ?? '') || !path?.startsWith(subjectsRoot())) return null
  return new Exit(sandboxed({ path }), ERRORS.sandboxed)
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
  exit = error instanceof Exit ? error : (heldBySandbox(error) ?? crash(error))
}
process.stdout.write(typeof exit.output === 'string' ? exit.output : `${JSON.stringify(exit.output)}\n`)
process.exitCode = exit.code
