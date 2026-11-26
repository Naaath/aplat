// The page's one source of truth: the subject its owner confirmed, plus the user's gestures still in flight,
// drawn on top of it with the engine (tldraw's sync client, cut down to docs/format.md "The server").
import {
  applyOps,
  empty,
  live,
  newSinceDone,
  replay,
  type Entry,
  type Id,
  type Json,
  type Op,
  type Subject,
} from '@aplat/engine'
import { createStore } from 'zustand/vanilla'

/** A log entry as the owner sends it over `/events`. */
export type Stored = Entry & { key: string }

/** A refusal as the owner answers it: a stable code, a detail and the CLI's hint. */
export type Refused = { error: string; detail: Json; hint: string }

export type Answer<T> = { ok: true; value: T } | { ok: false; refused: Refused }

export type Request = { key: string; base: number; head: number; ops: Op[] }

/** The owner, as the page reaches it. `post` and `events` throw when the connection fails. */
export type Transport = {
  subject: () => Promise<Answer<Subject>>
  post: (request: Request) => Promise<Answer<Stored>>
  /** Opens `/events` after `v`, then calls `entry` with each entry until the stream ends. */
  events: (after: number, on: { open: () => void; entry: (entry: Stored) => void }) => Promise<void>
  sleep: (ms: number) => Promise<void>
}

/** A gesture sent or about to be: it leaves once the confirmed subject holds its entry `v`. */
type Gesture = Request & { v: number | null }

type Link = 'connecting' | 'live' | 'lost' | 'refused'

export type SyncState = {
  link: Link
  confirmed: Subject
  log: Stored[]
  pending: Gesture[]
  /** The `v` of the user's latest entry: a request's `head`. */
  head: number
  /** The last refusal, until the user dismisses it or sends another gesture. */
  refusal: (Refused & { ops: Op[] }) | null
  /** What the page draws: the pending gestures applied to the confirmed subject. */
  display: Subject
  live: Set<Id>
  /** What an agent created or changed since the user's last Done. */
  fresh: Set<Id>
}

const RETRY_MS = [250, 500, 1000, 2000, 4000]

const refused = (refusal: Refused, ops: Op[] = []) => ({ refusal: { ...refusal, ops } })

export function createSync(transport: Transport) {
  const store = createStore<SyncState>(() => ({
    link: 'connecting',
    confirmed: empty(),
    log: [],
    pending: [],
    head: 0,
    refusal: null,
    display: empty(),
    live: new Set(),
    fresh: new Set(),
  }))

  // Every change goes through here, so what is drawn never lags what is known.
  const update = (change: Partial<SyncState>) => {
    const next = { ...store.getState(), ...change }
    const pending = next.pending.filter((gesture) => gesture.v === null || gesture.v > next.confirmed.version)
    const display = pending.reduce((subject, gesture) => {
      const applied = applyOps(subject, gesture.ops)
      return 'reason' in applied ? subject : applied.subject
    }, next.confirmed)
    store.setState({ ...change, pending, display, live: live(display), fresh: newSinceDone(next.log) })
  }

  // The gesture whose entry is `v` leaves once the confirmed subject reaches `v`. Gestures are the store's own.
  const committed = (key: string, v: number) => {
    const { pending, head } = store.getState()
    const gesture = pending.find((one) => one.key === key)
    if (gesture) gesture.v = v
    return Math.max(head, v)
  }

  const receive = (entry: Stored) => {
    const { log, confirmed, head } = store.getState()
    if (entry.v <= (log.at(-1)?.v ?? 0)) return
    // The entry can arrive before the answer to its request: its key says whose it is.
    const mine = entry.actor === 'user' ? committed(entry.key, entry.v) : head
    update({
      log: [...log, entry],
      // A reload may have put the confirmed subject ahead of the log.
      confirmed: entry.v > confirmed.version ? replay([entry], confirmed) : confirmed,
      head: mine,
    })
  }

  const reload = async () => {
    const answer = await transport.subject()
    if (!answer.ok) return update({ link: 'refused', ...refused(answer.refused) })
    if (answer.value.version > store.getState().confirmed.version) update({ confirmed: answer.value })
  }

  const deliver = async (gesture: Gesture, attempt = 0): Promise<void> => {
    const { key, base, head, ops } = gesture
    let answer: Answer<Stored>
    try {
      answer = await transport.post({ key, base, head, ops })
    } catch {
      // The answer was lost: the same key gets the stored entry back if the owner committed it.
      await transport.sleep(RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)] ?? 0)
      return deliver(gesture, attempt + 1)
    }
    if (answer.ok) return update({ head: committed(key, answer.value.v) })
    update({ pending: store.getState().pending.filter((one) => one !== gesture), ...refused(answer.refused, ops) })
    if (answer.refused.error === 'conflict') await reload()
  }

  /** Sends one gesture: drawn at once, sent at once, without waiting for the ones before it. */
  const send = (ops: Op[]) => {
    const { confirmed, head, pending } = store.getState()
    const gesture: Gesture = { key: crypto.randomUUID(), base: confirmed.version, head, ops, v: null }
    update({ pending: [...pending, gesture], refusal: null })
    void deliver(gesture)
  }

  // Follows the log for as long as the page lives, reconnecting where it left off.
  const follow = async () => {
    try {
      await transport.events(store.getState().log.at(-1)?.v ?? 0, {
        open: () => update({ link: 'live' }),
        entry: receive,
      })
    } catch {
      // The stream failed: reconnect below.
    }
    update({ link: 'lost' })
    await transport.sleep(RETRY_MS.at(-1) ?? 0)
    void follow()
  }

  /** Loads the subject, then follows its log. */
  const start = async () => {
    const answer = await transport.subject()
    if (!answer.ok) return update({ link: 'refused', ...refused(answer.refused) })
    update({ confirmed: answer.value })
    await follow()
  }

  const dismiss = () => update({ refusal: null })

  return { store, start, send, dismiss }
}
