// The owner's server: docs/format.md, "The server". It answers one request at a time: `Owner.handle` is
// synchronous, so nothing runs between a request's conflict check and its append.
import { closes, type Actor, type Json } from '@aplat/engine'
import { join, normalize, sep } from 'node:path'
import { isRecord } from './canonical.ts'
import { malformed, STATUSES, type Refused } from './errors.ts'
import { SESSION, type Stored } from './schema.ts'
import { answered, type Owner } from './store.ts'

type Tokens = { page: string; agent: string }

type Options = {
  slug: string
  owner: Owner
  tokens: Tokens
  /** The folder of the built page on disk, or an embedded pathname -> file map in a compiled binary. */
  page: string | ReadonlyMap<string, string>
  /** Runs once `POST /close` has answered and every connection is closed. */
  closed: () => void
  /** Runs when a route throws, and names the file that keeps the stack. */
  crashed: (error: unknown) => string
  /** Seconds a connection may stay idle, Bun's default if left out; the routes held open never time out. */
  idleTimeout?: number
  /** Port to listen on; 0 (the default) lets the OS pick one. */
  port?: number
}

/** The largest request body the server reads ("The server"). */
const LIMIT = 1 << 20

/** The body as text, or `null` once it passes `LIMIT`: reading stops there, so a huge body costs nothing. */
async function bounded(request: Request): Promise<string | null> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of request.body ?? []) {
    size += chunk.length
    if (size > LIMIT) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** An answer: a success, or the kind of refusal STATUSES gives its status [guard: scripts/guards/errors.ts]. */
const json = (body: unknown, kind?: keyof typeof STATUSES) =>
  Response.json(body, { status: kind && STATUSES[kind].status })

/** The kind of a refusal of `POST /ops`. */
function kindOf({ error, detail }: Refused): keyof typeof STATUSES {
  if (error === 'no-owner') return 'stopped'
  return isRecord(detail) && detail.reason === 'malformed' ? 'malformed' : 'refused'
}
const after = (url: URL) => Number(url.searchParams.get('after') ?? 0) || 0
const ignore = () => {}

export function serve({ slug, owner, tokens, page, closed, crashed, idleTimeout, port: requestedPort = 0 }: Options) {
  const listeners = new Set<(entry: Stored) => void>()
  // What ends a held route when the owner closes: a stream, or a `/done` still waiting.
  const enders = new Set<() => void>()
  let closing = false
  const noOwner: Refused = {
    error: 'no-owner',
    detail: { slug },
    hint: `The owner of ${slug} stopped: run aplat open ${slug}, then wait again.`,
  }

  // `Host` must name this server, and a present `Origin` must be this server: no other page reaches it.
  const foreign = (request: Request): Response | null => {
    const host = request.headers.get('host')
    const origin = request.headers.get('origin')
    const ours = host === `127.0.0.1:${port}` || host === `localhost:${port}`
    if (ours && (origin === null || origin === `http://${host}`)) return null
    const reason = ours ? 'origin' : 'host'
    return json(
      { error: 'forbidden', detail: { reason }, hint: `Open the page at the URL aplat open printed.` },
      'foreign',
    )
  }

  const actorOf = (request: Request): Actor | null => {
    const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
    if (token === tokens.page) return 'user'
    if (token !== tokens.agent) return null
    const session = request.headers.get('x-aplat-session') || 'default'
    return SESSION.test(session) ? `agent:${session}` : null
  }

  type Route = (request: Request, actor: Actor, url: URL) => Response | Promise<Response>
  const guarded =
    (route: Route) =>
    (request: Request): Response | Promise<Response> => {
      const refused = foreign(request)
      if (refused) return refused
      const actor = actorOf(request)
      if (!actor) {
        const hint =
          'Send Authorization: Bearer <token>: the page token from the URL, or the agent token of server.json.'
        return json({ error: 'forbidden', detail: { reason: 'token' }, hint }, 'token')
      }
      if (closing) return json(noOwner, 'stopped')
      return route(request, actor, new URL(request.url))
    }

  const ops: Route = async (request, actor) => {
    const version = owner.subject.version
    const bad = (problem: string) =>
      json(malformed({ reason: 'malformed', issues: [{ at: '', problem }] }, slug, version), 'malformed')
    if (!request.headers.get('content-type')?.startsWith('application/json')) return bad('send application/json')
    const text = await bounded(request)
    if (text === null) return json(malformed({ reason: 'too-large', limit: LIMIT }, slug, version), 'too-large')
    // The owner may have closed while the body arrived: past that point it never writes.
    if (closing) return json(noOwner, 'stopped')
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      return bad('the body is not JSON')
    }
    const answer = owner.handle(actor, body)
    if (!answer.ok) return json(answer.refused, kindOf(answer.refused))
    if (!answer.replayed) {
      for (const listener of listeners) listener(answer.entry)
      owner.save()
    }
    return json(answered(answer))
  }

  const events: Route = (request, _actor, url) => {
    server.timeout(request, 0)
    const encoder = new TextEncoder()
    let send: (entry: Stored) => void = ignore
    let end: () => void = ignore
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        send = (entry) => controller.enqueue(encoder.encode(`id: ${entry.v}\ndata: ${JSON.stringify(entry)}\n\n`))
        end = () => controller.close()
        owner.entries.filter((entry) => entry.v > after(url)).forEach(send)
        listeners.add(send)
        enders.add(end)
      },
      cancel() {
        listeners.delete(send)
        enders.delete(end)
      },
    })
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } })
  }

  const done: Route = (request, _actor, url) => {
    server.timeout(request, 0)
    const found = owner.entries.find((entry) => entry.v > after(url) && closes(entry))
    if (found) return json({ done: found.v })
    return new Promise<Response>((resolve) => {
      const stop = () => {
        listeners.delete(listener)
        enders.delete(end)
      }
      const listener = (entry: Stored) => {
        if (!closes(entry)) return
        stop()
        resolve(json({ done: entry.v }))
      }
      const end = () => {
        stop()
        resolve(json(noOwner, 'stopped'))
      }
      listeners.add(listener)
      enders.add(end)
      request.signal.addEventListener('abort', stop)
    })
  }

  const close: Route = () => {
    closing = true
    const failure = owner.close()
    for (const end of enders) end()
    void server.stop().then(closed)
    return json(failure ? { closed: true, snapshot: failure } : { closed: true })
  }

  const pageRoot = typeof page === 'string' ? normalize(page) : null
  const pagePrefix = pageRoot === null ? null : pageRoot.endsWith(sep) ? pageRoot : `${pageRoot}${sep}`

  const asset = async (request: Request): Promise<Response> => {
    const refused = foreign(request)
    if (refused) return refused
    const { pathname } = new URL(request.url)
    if (request.method === 'GET') {
      if (typeof page !== 'string') {
        const key = pathname === '/' ? '/index.html' : pathname
        const target = page.get(key)
        if (target !== undefined) return new Response(Bun.file(target))
      } else if (pageRoot !== null && pagePrefix !== null) {
        const file = Bun.file(normalize(join(pageRoot, pathname === '/' ? 'index.html' : pathname)))
        if (file.name?.startsWith(pagePrefix) && (await file.exists())) return new Response(file)
      }
    }
    const hint = pathname === '/' ? 'The page is not built: run mise run build.' : 'No such route.'
    return json({ error: 'usage', detail: { path: pathname }, hint }, 'missing')
  }

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: requestedPort,
    idleTimeout,
    routes: {
      '/subject': {
        GET: guarded(() => json({ slug: owner.slug, version: owner.subject.version, subject: owner.subject })),
      },
      '/ops': { POST: guarded(ops) },
      '/events': { GET: guarded(events) },
      '/done': { GET: guarded(done) },
      '/close': { POST: guarded(close) },
    },
    fetch: asset,
    error(error) {
      const file = crashed(error)
      const detail: Json = { message: error.message, file }
      return json({ error: 'internal', detail, hint: `aplat failed unexpectedly; the stack is in ${file}.` }, 'crashed')
    },
  })
  // Read once: once stopped, the server reports another port, and a request behind `/close` must still get 503.
  const port = server.port
  return server
}
