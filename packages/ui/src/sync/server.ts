// The owner's routes, as docs/format.md "The server" lists them, reached with the page token.
import type { Subject } from '@aplat/engine'
import type { Answer, Refused, Stored, Transport } from './store.ts'

const KEY = 'aplat.token'

/**
 * The page token: read once from the URL's fragment, which browsers never send, then dropped from the address bar
 * and kept in sessionStorage, so a reload keeps working. A browser that blocks site data keeps it in memory only.
 */
export function pageToken(): string | null {
  const fromUrl = new URLSearchParams(location.hash.slice(1)).get('token')
  if (fromUrl) history.replaceState(null, '', location.pathname + location.search)
  try {
    if (fromUrl) sessionStorage.setItem(KEY, fromUrl)
    return fromUrl ?? sessionStorage.getItem(KEY)
  } catch {
    return fromUrl
  }
}

/** How long the page waits for the owner to answer a gesture before it counts the attempt as failed. */
const POST_TIMEOUT_MS = 10_000

const NO_TOKEN: Refused = {
  error: 'forbidden',
  detail: { reason: 'no-token' },
  hint: 'Open the page at the URL aplat open printed: it carries the token this page needs.',
}

// The owner answers JSON: the value on a success, `{ error, detail, hint }` otherwise.
async function answerOf<T>(response: Response): Promise<Answer<T>> {
  const body = await response.json()
  return response.ok ? { ok: true, value: body } : { ok: false, refused: body }
}

/** Splits server-sent events, one entry per event, its `data:` on one line, events apart by a blank line. */
async function read(body: ReadableStream<Uint8Array>, entry: (entry: Stored) => void) {
  // A reader loop, not `for await`: Safari cannot iterate a stream.
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const next = async (buffer: string): Promise<void> => {
    const chunk = await reader.read()
    if (chunk.done) return
    const events = (buffer + decoder.decode(chunk.value, { stream: true })).split('\n\n')
    const rest = events.pop() ?? ''
    for (const event of events) {
      const data = event.split('\n').find((line) => line.startsWith('data: '))
      if (data) entry(JSON.parse(data.slice('data: '.length)))
    }
    return next(rest)
  }
  await next('')
}

export function http(token: string | null): Transport {
  const authorization = `Bearer ${token}`
  return {
    async subject() {
      if (!token) return { ok: false, refused: NO_TOKEN }
      return answerOf<{ slug: string; subject: Subject }>(await fetch('/subject', { headers: { authorization } }))
    },
    // A request the owner never answers fails after a while, like a lost connection: the page retries it, then stops.
    async post(request) {
      const timeout = new AbortController()
      const timer = setTimeout(() => timeout.abort(), POST_TIMEOUT_MS)
      try {
        const response = await fetch('/ops', {
          method: 'POST',
          headers: { authorization, 'content-type': 'application/json' },
          body: JSON.stringify(request),
          signal: timeout.signal,
        })
        return await answerOf<Stored>(response)
      } finally {
        clearTimeout(timer)
      }
    },
    async events(after, on) {
      const response = await fetch(`/events?after=${after}`, { headers: { authorization } })
      if (!response.ok) {
        const answer = await answerOf<never>(response)
        return answer.ok ? null : answer.refused
      }
      if (!response.body) throw new Error('/events answered without a stream')
      on.open()
      await read(response.body, on.entry)
      return null
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }
}
