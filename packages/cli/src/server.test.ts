// The owner's server in this process, over real HTTP: docs/format.md, "The server".
import { afterEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { serve } from './server.ts'
import { files, Owner } from './store.ts'
import { cleanup, FILING, json, MALFORMED, temporary, versionOf } from './testing.ts'

const TOKENS = { page: 'p'.repeat(64), agent: 'a'.repeat(64) }
const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  cleanup()
})

const as = (token: string, session?: string) => ({
  authorization: `Bearer ${token}`,
  'content-type': 'application/json',
  ...(session ? { 'x-aplat-session': session } : {}),
})
function started({ idleTimeout }: { idleTimeout?: number } = {}) {
  const dir = join(temporary(), 's')
  mkdirSync(dir)
  writeFileSync(files(dir).log, '')
  writeFileSync(files(dir).server, '{}')
  const page = temporary()
  writeFileSync(join(page, 'index.html'), '<!doctype html><title>aplat</title>')
  const owner = Owner.start(dir, 's')
  if (!owner.ok) throw new Error('the owner did not start')
  const stopped = Promise.withResolvers<void>()
  const server = serve({
    slug: 's',
    owner: owner.owner,
    tokens: TOKENS,
    page,
    closed: () => stopped.resolve(),
    crashed: () => join(dir, 'crash.txt'),
    idleTimeout,
  })
  stops.push(() => {
    void server.stop(true)
    owner.owner.close()
  })
  const origin = `http://127.0.0.1:${server.port}`

  let keys = 0
  const post = (token: string, body: unknown, session?: string) =>
    fetch(`${origin}/ops`, { method: 'POST', headers: as(token, session), body: json(body) })
  const send = (token: string, base: number, ops: unknown[], session?: string) =>
    post(token, { key: `k${(keys += 1)}`, base, head: 0, ops }, session)
  const lines = () => readFileSync(files(dir).log, 'utf8').split('\n').filter(Boolean)
  return { dir, page, origin, as, post, send, lines, stopped: stopped.promise }
}

test('serves the page to anyone who names this server, and every other route only with a token', async () => {
  const s = started()
  const page = await fetch(`${s.origin}/`)
  expect(page.status).toBe(200)
  expect(await page.text()).toContain('<title>aplat</title>')
  expect((await fetch(`${s.origin}/nothing.js`)).status).toBe(404)
  // A sibling folder whose path shares the page folder's prefix stays out of reach.
  const sibling = `${s.page}-sibling`
  mkdirSync(sibling, { recursive: true })
  try {
    writeFileSync(join(sibling, 'secret.txt'), 'nope')
    const siblingName = sibling.slice(sibling.lastIndexOf('/') + 1)
    expect((await fetch(`${s.origin}/../${siblingName}/secret.txt`)).status).toBe(404)
  } finally {
    rmSync(sibling, { recursive: true, force: true })
  }
  const refusals: Promise<{ path?: string; status: number; body: unknown }>[] = []
  for (const [method, path] of [
    ['GET', '/subject'],
    ['POST', '/ops'],
    ['GET', '/events'],
    ['GET', '/done'],
    ['POST', '/close'],
  ]) {
    refusals.push(
      fetch(`${s.origin}${path}`, { method, headers: { authorization: 'Bearer nope' } }).then(async (refused) => ({
        path,
        status: refused.status,
        body: await refused.json(),
      })),
    )
  }
  for (const refused of await Promise.all(refusals)) {
    expect(refused).toMatchObject({ status: 401, body: { error: 'forbidden', detail: { reason: 'token' } } })
  }
  const subject = await fetch(`${s.origin}/subject`, { headers: s.as(TOKENS.agent) })
  expect(await subject.json()).toMatchObject({ slug: 's', version: 0, subject: { title: '' } })
})

test('refuses a request whose Host is not this server, or whose Origin is another page', async () => {
  const s = started()
  const port = new URL(s.origin).port
  const host = await fetch(`${s.origin}/`, { headers: { host: `evil.example:${port}` } })
  expect(host.status).toBe(403)
  expect(await host.json()).toMatchObject({ error: 'forbidden', detail: { reason: 'host' } })
  const origin = await fetch(`${s.origin}/subject`, {
    headers: { ...s.as(TOKENS.page), origin: 'http://evil.example' },
  })
  expect(await origin.json()).toMatchObject({ error: 'forbidden', detail: { reason: 'origin' } })
  const localhost = await fetch(`${s.origin}/subject`, {
    headers: { ...s.as(TOKENS.page), host: `localhost:${port}`, origin: `http://localhost:${port}` },
  })
  expect(localhost.status).toBe(200)
})

test('the page token makes the user, the agent token an agent session, and only the user decides', async () => {
  const s = started()
  expect(await (await s.send(TOKENS.agent, 0, FILING, 'b')).json()).toMatchObject({
    v: 1,
    actor: 'agent:b',
    warnings: [],
  })
  const agentDecides = await s.send(TOKENS.agent, 1, [{ type: 'decide', fork: 'f1', branch: 0 }])
  expect(agentDecides.status).toBe(409)
  expect(await agentDecides.json()).toMatchObject({
    error: 'forbidden',
    detail: { reason: 'user-only' },
    hint: expect.any(String),
  })
  const userDecides = await s.send(TOKENS.page, 1, [{ type: 'decide', fork: 'f1', branch: 0 }])
  expect(await userDecides.json()).toMatchObject({ v: 2, actor: 'user' })
})

test('refuses a malformed request with invalid before the engine sees it, and writes nothing', async () => {
  const s = started()
  const answers = await Promise.all(
    Object.entries(MALFORMED).map(async ([name, ops]) => {
      const answer = await s.post(TOKENS.agent, { key: name, base: 0, head: 0, ops })
      return { name, status: answer.status, body: await answer.json() }
    }),
  )
  for (const answer of answers) {
    expect(answer).toMatchObject({ status: 400, body: { error: 'invalid', detail: { reason: 'malformed' } } })
  }
  const ops = FILING.slice(0, 1)
  const shapes: Promise<number>[] = []
  for (const body of [
    { key: 'k', base: -1, head: 0, ops },
    { key: 'k', base: 0, head: 1.5, ops },
    { key: 'k', base: '0', head: 0, ops },
    { base: 0, head: 0, ops },
    { key: 'k', base: 0, head: 0, ops, extra: true },
  ]) {
    shapes.push(s.post(TOKENS.agent, body).then((answer) => answer.status))
  }
  expect(await Promise.all(shapes)).toEqual([400, 400, 400, 400, 400])
  const text = await fetch(`${s.origin}/ops`, {
    method: 'POST',
    headers: { ...s.as(TOKENS.agent), 'content-type': 'text/plain' },
    body: json({}),
  })
  expect(await text.json()).toMatchObject({ error: 'invalid', detail: { reason: 'malformed' } })
  const notJson = await fetch(`${s.origin}/ops`, { method: 'POST', headers: s.as(TOKENS.agent), body: '{' })
  expect(notJson.status).toBe(400)
  const big = await fetch(`${s.origin}/ops`, { method: 'POST', headers: s.as(TOKENS.agent), body: 'x'.repeat(2 << 20) })
  expect(big.status).toBe(413)
  expect(s.lines()).toEqual([])
})

test('answers one request at a time: twenty requests sent at once commit twenty entries without a gap', async () => {
  const s = started()
  const answers = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      s.send(
        TOKENS.agent,
        0,
        [{ type: 'create', id: `o${index + 1}`, item: { kind: 'outcome', text: `${index}` } }],
        `s${index}`,
      ),
    ),
  )
  const versions = await Promise.all(answers.map(async (answer) => versionOf(await answer.json())))
  expect(versions.toSorted((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1))
  expect(s.lines().map((line) => JSON.parse(line).v)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1))
})

test('streams every entry after a version as a server-sent event, then each new one', async () => {
  const s = started()
  await s.send(TOKENS.agent, 0, FILING.slice(0, 1))
  await s.send(TOKENS.agent, 1, FILING.slice(1, 2))
  const events = await fetch(`${s.origin}/events?after=1`, { headers: s.as(TOKENS.page) })
  expect(events.headers.get('content-type')).toBe('text/event-stream')
  const reader = events.body?.getReader()
  const decoder = new TextDecoder()
  let text = ''
  const until = async (needle: string): Promise<void> => {
    if (text.includes(needle)) return
    text += decoder.decode((await reader?.read())?.value)
    return until(needle)
  }
  await until('\n\n')
  expect(text).toStartWith('id: 2\ndata: {')
  await s.send(TOKENS.page, 2, FILING.slice(2, 3))
  await until('id: 3\n')
  expect(text).not.toContain('id: 1\n')
  await reader?.cancel()
})

test('holds /done open until the user clicks Done, and answers no-owner when the owner closes first', async () => {
  const s = started()
  const waiting = fetch(`${s.origin}/done?after=0`, { headers: s.as(TOKENS.agent) })
  await s.send(TOKENS.agent, 0, FILING.slice(0, 1))
  await s.send(TOKENS.page, 1, [{ type: 'done' }])
  expect(await (await waiting).json()).toEqual({ done: 2 })
  expect(await (await fetch(`${s.origin}/done?after=0`, { headers: s.as(TOKENS.agent) })).json()).toEqual({ done: 2 })
  const stranded = fetch(`${s.origin}/done?after=2`, { headers: s.as(TOKENS.agent) })
  expect(await (await fetch(`${s.origin}/close`, { method: 'POST', headers: s.as(TOKENS.agent) })).json()).toEqual({
    closed: true,
  })
  const answer = await stranded
  expect(answer.status).toBe(503)
  expect(await answer.json()).toMatchObject({ error: 'no-owner', hint: expect.stringContaining('aplat open s') })
})

test('close writes the snapshot, removes server.json and frees the lock', async () => {
  const s = started()
  await s.send(TOKENS.agent, 0, FILING.slice(0, 1))
  expect(await (await fetch(`${s.origin}/close`, { method: 'POST', headers: s.as(TOKENS.page) })).json()).toEqual({
    closed: true,
  })
  expect(existsSync(files(s.dir).server)).toBe(false)
  expect(JSON.parse(readFileSync(files(s.dir).snapshot, 'utf8'))).toMatchObject({ version: 1 })
  const next = Owner.start(s.dir, 's')
  expect(next.ok).toBe(true)
  if (next.ok) next.owner.close()
})

/** A whole answer: its status line, its headers and a JSON body. */
const ANSWERED = /HTTP\/1\.1 [2-5]\d\d [\s\S]*\r\n\r\n\{[\s\S]*\}$/

/** A raw HTTP/1.1 connection to the server, to send a request in pieces and read what comes back. */
async function connection(origin: string) {
  const { hostname, port } = new URL(origin)
  let received = ''
  const waiting: (() => void)[] = []
  const socket = await Bun.connect({
    hostname,
    port: Number(port),
    socket: {
      data(_socket, data) {
        received += data.toString()
        for (const wake of waiting.splice(0)) wake()
      },
    },
  })
  stops.push(() => socket.end())
  // Resolves once what came back holds `needle`, or a whole JSON answer for a RegExp like ANSWERED.
  const until = async (needle: string | RegExp): Promise<string> => {
    if (typeof needle === 'string' ? received.includes(needle) : needle.test(received)) return received
    await new Promise<void>((resolve) => waiting.push(resolve))
    return until(needle)
  }
  return { write: (text: string) => socket.write(text), until }
}

test('a request whose body still arrives when the owner closes is refused with no-owner, and writes nothing', async () => {
  const s = started()
  const body = json({ key: 'late', base: 0, head: 0, ops: FILING.slice(0, 1) })
  const late = await connection(s.origin)
  const { host } = new URL(s.origin)
  late.write(
    `POST /ops HTTP/1.1\r\nHost: ${host}\r\nAuthorization: Bearer ${TOKENS.agent}\r\nContent-Type: application/json\r\n` +
      `Expect: 100-continue\r\nContent-Length: ${body.length}\r\n\r\n${body.slice(0, 10)}`,
  )
  // The server answers 100 Continue once the route reads the body: the request is in flight.
  await late.until('100 Continue')
  expect(await (await fetch(`${s.origin}/close`, { method: 'POST', headers: s.as(TOKENS.agent) })).json()).toEqual({
    closed: true,
  })
  late.write(body.slice(10))
  const answer = await late.until(ANSWERED)
  expect(answer).toContain('HTTP/1.1 503')
  expect(answer).toContain('"error":"no-owner"')
  expect(s.lines()).toEqual([])
})

test('a request sent right behind the close, on the same connection, is refused with no-owner', async () => {
  const s = started()
  const pipelined = await connection(s.origin)
  const { host } = new URL(s.origin)
  const headers = `Host: ${host}\r\nAuthorization: Bearer ${TOKENS.agent}\r\n`
  pipelined.write(`POST /close HTTP/1.1\r\n${headers}\r\nGET /subject HTTP/1.1\r\n${headers}\r\n`)
  const answer = await pipelined.until(/"closed"[\s\S]*HTTP\/1\.1 [2-5]\d\d [\s\S]*\r\n\r\n\{[\s\S]*\}$/)
  const second = answer.slice(answer.lastIndexOf('HTTP/1.1'))
  expect(second).toStartWith('HTTP/1.1 503')
  expect(second).toContain('"error":"no-owner"')
})

test('a body that is not application/json is refused before it is read, even a valid request', async () => {
  const s = started()
  const text = await fetch(`${s.origin}/ops`, {
    method: 'POST',
    headers: { ...s.as(TOKENS.agent), 'content-type': 'text/plain' },
    body: json({ key: 'k', base: 0, head: 0, ops: FILING.slice(0, 1) }),
  })
  expect(text.status).toBe(400)
  expect(await text.json()).toMatchObject({ error: 'invalid', detail: { reason: 'malformed' } })
  expect(s.lines()).toEqual([])
})

test('a body over 1 MB gets 413 and a refusal with its hint, as every other refusal', async () => {
  const s = started()
  const big = await fetch(`${s.origin}/ops`, { method: 'POST', headers: s.as(TOKENS.agent), body: 'x'.repeat(2 << 20) })
  expect(big.status).toBe(413)
  expect(await big.json()).toMatchObject({
    error: 'invalid',
    detail: { reason: 'too-large', limit: 1 << 20 },
    hint: expect.stringContaining('1 MB'),
  })
  expect(s.lines()).toEqual([])
})

test('each commit writes the snapshot at once, before the owner closes', async () => {
  const s = started()
  await s.send(TOKENS.agent, 0, FILING.slice(0, 1))
  expect(JSON.parse(readFileSync(files(s.dir).snapshot, 'utf8'))).toMatchObject({ version: 1 })
})

test('a snapshot that cannot be written fails no committed request, and the close still frees the subject', async () => {
  const s = started()
  // A folder where the snapshot goes: renaming a new snapshot over it fails, as a full disk fails the write.
  mkdirSync(files(s.dir).snapshot)
  const committed = await s.send(TOKENS.agent, 0, FILING.slice(0, 1))
  expect(committed.status).toBe(200)
  expect(await committed.json()).toMatchObject({ v: 1 })
  expect(s.lines()).toHaveLength(1)
  const closing = await fetch(`${s.origin}/close`, { method: 'POST', headers: s.as(TOKENS.agent) })
  expect(closing.status).toBe(200)
  expect(await closing.json()).toEqual({ closed: true, snapshot: expect.stringContaining('was not written') })
  expect(existsSync(files(s.dir).server)).toBe(false)
  const next = Owner.start(s.dir, 's')
  expect(next.ok).toBe(true)
  if (next.ok) next.owner.close()
  await s.stopped
})

// Bun closes an idle connection at the earliest 4 s after it opened, whatever the idle timeout below that: each held
// route opens the first connection of its own server, and stays idle past it.
test('routes held open outlive the idle timeout of every other connection', async () => {
  const waiter = started({ idleTimeout: 1 })
  const streamer = started({ idleTimeout: 1 })
  const waiting = fetch(`${waiter.origin}/done?after=0`, { headers: waiter.as(TOKENS.agent) })
  const events = fetch(`${streamer.origin}/events?after=0`, { headers: streamer.as(TOKENS.page) })
  await Bun.sleep(5000)
  await waiter.send(TOKENS.page, 0, [{ type: 'done' }])
  await streamer.send(TOKENS.agent, 0, FILING.slice(0, 1))
  expect(await (await waiting).json()).toEqual({ done: 1 })
  const reader = (await events).body?.getReader()
  expect(new TextDecoder().decode((await reader?.read())?.value)).toStartWith('id: 1\n')
  await reader?.cancel()
}, 15_000)
