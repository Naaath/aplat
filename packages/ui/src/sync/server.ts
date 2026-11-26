// The owner's routes, as docs/format.md "The server" lists them, reached with the page token.
import type { Subject } from '@aplat/engine'
import type { Answer, Refused, Stored, Transport } from './store.ts'

const KEY = 'aplat.token'

/**
 * The page token: read once from the URL's fragment, which browsers never send, then kept in sessionStorage
 * and dropped from the address bar, so a reload keeps working and the token is not left on screen.
 */
export function pageToken(): string | null {
  const fromUrl = new URLSearchParams(location.hash.slice(1)).get('token')
  if (fromUrl) {
    sessionStorage.setItem(KEY, fromUrl)
    history.replaceState(null, '', location.pathname + location.search)
  }
  return sessionStorage.getItem(KEY)
}

const NO_TOKEN: Refused = {
  error: 'forbidden',
  detail: { reason: 'token' },
  hint: 'Open the page at the URL aplat open printed: it carries the token this page needs.',
}

// The owner answers JSON: the value on a success, `{ error, detail, hint }` otherwise.
async function answerOf<T>(response: Response): Promise<Answer<T>> {
  const body = await response.json()
  return response.ok ? { ok: true, value: body } : { ok: false, refused: body }
}

export function http(token: string | null): Transport {
  const authorization = `Bearer ${token}`
  return {
    async subject() {
      if (!token) return { ok: false, refused: NO_TOKEN }
      const answer = await answerOf<{ subject: Subject }>(await fetch('/subject', { headers: { authorization } }))
      return answer.ok ? { ok: true, value: answer.value.subject } : answer
    },
    async post(request) {
      const response = await fetch('/ops', {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json' },
        body: JSON.stringify(request),
      })
      return answerOf<Stored>(response)
    },
    async events(after, on) {
      const response = await fetch(`/events?after=${after}`, { headers: { authorization } })
      if (!response.ok || !response.body) throw new Error(`/events answered ${response.status}`)
      on.open()
      // One event per entry, its `data:` on a single line, events apart by a blank line.
      let buffer = ''
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
        const events = (buffer + chunk).split('\n\n')
        buffer = events.pop() ?? ''
        for (const event of events) {
          const data = event.split('\n').find((line) => line.startsWith('data: '))
          if (data) on.entry(JSON.parse(data.slice('data: '.length)))
        }
      }
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }
}
