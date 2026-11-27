// The page's one source of truth: the subject its owner confirmed, plus the user's gestures still in flight,
// drawn on top of it with the engine (tldraw's sync client, cut down to docs/format.md "The server").
import {
  agentChanges,
  applyOps,
  createdBy,
  changesNothing,
  empty,
  isRevert,
  live,
  newSinceDone,
  onlyOutcome,
  ranking,
  rejected,
  replay,
  warnings,
  type Actor,
  type AgentChange,
  type Entry,
  type Id,
  type Json,
  type Op,
  type Ops,
  type Ranked,
  type Revert,
  type Subject,
  type Warning,
} from '@aplat/engine'
import { createStore } from 'zustand/vanilla'

/** A log entry as the owner sends it over `/events`, with the time the owner wrote it. */
export type Stored = Entry & { key: string; at: string }

/** A refusal as the owner answers it: a stable code, a detail and the CLI's hint. */
export type Refused = { error: string; detail: Json; hint: string }

export type Answer<T> = { ok: true; value: T } | { ok: false; refused: Refused }

export type Request = { key: string; base: number; head: number; ops: Ops }

/** The owner, as the page reaches it. Each call throws when the connection fails. */
export type Transport = {
  /** The subject and its slug, the name `aplat open` takes. */
  subject: () => Promise<Answer<{ slug: string; subject: Subject }>>
  post: (request: Request) => Promise<Answer<Stored>>
  /**
   * Opens `/events` after `v` and calls `entry` with each entry. Resolves when the stream ends: with the owner's
   * refusal when it would not open it, else with `null`.
   */
  events: (after: number, on: { open: () => void; entry: (entry: Stored) => void }) => Promise<Refused | null>
  sleep: (ms: number) => Promise<void>
}

/** What became of a gesture: the owner saved it, refused it, or the page stopped before it could. */
export type Outcome = 'saved' | 'unsaved' | Refused

/**
 * A gesture waiting for the owner: it leaves once the confirmed subject holds its entry `v`. Its request is fixed
 * when the user makes it, with the version they saw as `base`, so a change they never saw conflicts with it. A quiet
 * gesture's refusal goes to its caller alone, not to the page's notice.
 */
type Gesture = { request: Request; v: number | null; quiet: boolean; settle: (outcome: Outcome) => void }

/**
 * `stopped` is for good: the owner stopped, restarted or no longer knows this page's token, and only the URL a new
 * `aplat open` prints reaches it. `refused` is a first load the owner refused, a missing token among others.
 */
type Link = 'connecting' | 'live' | 'lost' | 'stopped' | 'refused'

export type SyncState = {
  link: Link
  /** The subject's slug, from the first load: the page names it when it says to run `aplat open` again. */
  slug: string
  confirmed: Subject
  log: Stored[]
  /** The user's gestures the confirmed subject does not hold yet, oldest first, sent one at a time. */
  pending: Gesture[]
  /** Once stopped: each gesture the owner never confirmed. */
  unsaved: { key: string; ops: Ops }[]
  /** A gesture's request went unanswered and is being sent again: the owner may be hung while the stream lives. */
  retrying: boolean
  /** The `v` of the user's latest entry: a request's `head`. */
  head: number
  /** The last refusal, until the user dismisses it or another refusal replaces it. */
  refusal: (Refused & { ops: Ops }) | null
  /** What the page draws: the pending gestures applied to the confirmed subject. */
  display: Subject
  live: Set<Id>
  rejected: Set<Id>
  /** The one live outcome, once every other is rejected. */
  reached: Id | null
  /** What agents created, changed or deleted since the user's last Done, one row per item or framing field. */
  changes: AgentChange[]
  /** What is new: what an agent created or changed since the user's last Done. */
  fresh: Set<Id>
  /** Who created each item, from the log. */
  createdBy: Map<Id, Actor>
  /** The engine's warnings on what is drawn, by the item they flag. */
  warnings: Map<Id, Warning[]>
  /** The open live forks the user decides, in the order to decide them. */
  ranking: Ranked[]
  /** The live forks whose two branches lead to the same thing. */
  changesNothing: Set<Id>
}

/** The waits between attempts to reach the owner; once they run out, the page stops. */
const RETRY_MS = [250, 500, 1000, 2000, 4000]

const isRecord = (value: Json): value is { readonly [key: string]: Json } =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** One field of a refusal's detail, which comes from the owner: what is there, and nothing when it is not. */
export function field(detail: Json, key: string): string {
  const value = isRecord(detail) ? detail[key] : undefined
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

/** A refusal no retry gets past: the owner is closing, or does not know this page's token (a restart). */
const fatal = ({ error, detail }: Refused) =>
  error === 'no-owner' || (error === 'forbidden' && field(detail, 'reason') === 'token')

/** Every gesture of the user is confirmed and its entry is in the log. */
const isCaughtUp = ({ pending, log, head }: SyncState) => pending.length === 0 && (log.at(-1)?.v ?? 0) >= head

export function createSync(transport: Transport) {
  const store = createStore<SyncState>(() => ({
    link: 'connecting',
    slug: '',
    confirmed: empty(),
    log: [],
    pending: [],
    unsaved: [],
    retrying: false,
    head: 0,
    refusal: null,
    display: empty(),
    live: new Set(),
    rejected: new Set(),
    reached: null,
    changes: [],
    fresh: new Set(),
    createdBy: new Map(),
    warnings: new Map(),
    ranking: [],
    changesNothing: new Set(),
  }))

  // Every change goes through here, so what is drawn never lags what is known.
  const update = (change: Partial<SyncState>) => {
    const next = { ...store.getState(), ...change }
    const pending = next.pending.filter((gesture) => gesture.v === null || gesture.v > next.confirmed.version)
    // An undo or a redo is drawn once the owner answers it: what it takes back depends on the log.
    const display = pending.reduce((subject, { request: { ops } }) => {
      if (isRevert(ops)) return subject
      const applied = applyOps(subject, ops)
      return 'reason' in applied ? subject : applied.subject
    }, next.confirmed)
    store.setState({
      ...change,
      pending,
      display,
      live: live(display),
      rejected: rejected(display),
      reached: onlyOutcome(display),
      changes: change.log ? agentChanges(change.log) : next.changes,
      fresh: change.log ? newSinceDone(change.log) : next.fresh,
      createdBy: change.log ? createdBy(change.log) : next.createdBy,
      warnings: Map.groupBy(warnings(display), (warning) => warning.item),
      ranking: ranking(display),
      changesNothing: changesNothing(display),
    })
  }

  /** For good: what the owner never confirmed is listed as unsaved and no longer drawn. */
  const stop = () => {
    const { pending, link } = store.getState()
    if (link === 'stopped') return
    const unsent = pending.filter((gesture) => gesture.v === null)
    unsent.forEach((gesture) => gesture.settle('unsaved'))
    update({
      link: 'stopped',
      pending: pending.filter((gesture) => gesture.v !== null),
      unsaved: unsent.map(({ request: { key, ops } }) => ({ key, ops })),
    })
  }

  // The gesture whose entry is `v` leaves once the confirmed subject reaches `v`. Gestures are the store's own.
  const committed = (key: string, v: number) => {
    const { pending, head } = store.getState()
    const gesture = pending.find((one) => one.request.key === key)
    if (gesture && gesture.v === null) {
      gesture.v = v
      gesture.settle('saved')
    }
    return Math.max(head, v)
  }

  const receive = (entry: Stored) => {
    const { log, confirmed, head } = store.getState()
    if (entry.v <= (log.at(-1)?.v ?? 0)) return
    // The entry can arrive before the answer to its request: its key says whose it is.
    const mine = entry.actor === 'user' ? committed(entry.key, entry.v) : head
    // A reload may have put the confirmed subject ahead of the log: replay skips what it holds.
    update({ log: [...log, entry], confirmed: replay([entry], confirmed), head: mine })
  }

  const reload = async () => {
    const answer = await transport.subject().catch(() => null)
    // A failed reload changes nothing: the stream, retrying, decides whether the owner is gone.
    if (!answer) return
    if (!answer.ok) return fatal(answer.refused) ? stop() : undefined
    if (answer.value.subject.version > store.getState().confirmed.version) update({ confirmed: answer.value.subject })
  }

  const deliver = async (gesture: Gesture) => {
    // A retry after a lost answer is the same request, and gets the stored entry back.
    const { request } = gesture
    const attempt = async (waits: readonly number[]): Promise<Answer<Stored> | null> => {
      const answer = await transport.post(request).catch(() => null)
      const [wait, ...rest] = waits
      if (answer || wait === undefined) return answer
      update({ retrying: true })
      await transport.sleep(wait)
      return attempt(rest)
    }
    const answer = await attempt(RETRY_MS)
    update({ retrying: false })
    if (!answer) return stop()
    if (answer.ok) return update({ head: committed(request.key, answer.value.v) })
    if (fatal(answer.refused)) return stop()
    const pending = store.getState().pending.filter((one) => one !== gesture)
    update(gesture.quiet ? { pending } : { pending, refusal: { ...answer.refused, ops: request.ops } })
    gesture.settle(answer.refused)
    // Not awaited: the next gesture's request is already fixed, so a reload that never answers holds nothing back.
    if (answer.refused.error === 'conflict') void reload()
  }

  // One gesture in flight at a time, in the order the user made them: a later one is sent after the earlier answer.
  let sending = false
  const pump = async (): Promise<void> => {
    const { link, pending } = store.getState()
    const next = link === 'stopped' ? undefined : pending.find((one) => one.v === null)
    if (sending || !next) return
    sending = true
    await deliver(next)
    sending = false
    return pump()
  }

  const queue = (ops: Ops, quiet: boolean): Promise<Outcome> => {
    if (store.getState().link === 'stopped') return Promise.resolve('unsaved')
    return new Promise((settle) => {
      const { pending, confirmed, head } = store.getState()
      const request = { key: crypto.randomUUID(), base: confirmed.version, head, ops }
      update({ pending: [...pending, { request, v: null, quiet, settle }] })
      void pump()
    })
  }

  /** Draws a gesture at once and queues it; settles `true` once the owner saved it, `false` if it never will. */
  const send = (ops: Op[]): Promise<boolean> => queue(ops, false).then((outcome) => outcome === 'saved')

  /** Queues an undo or a redo of entry `v`; its refusal comes back to the caller, which decides what to say. */
  const revert = (type: Revert['type'], v: number): Promise<Outcome> => queue([{ type, v }], true)

  /** Resolves once every gesture of the user is confirmed and its entry is in the log, so the stacks are complete. */
  const caughtUp = (): Promise<void> =>
    new Promise((done) => {
      if (isCaughtUp(store.getState())) return done()
      const off = store.subscribe((state) => {
        if (!isCaughtUp(state)) return
        off()
        done()
      })
    })

  // Follows the log, reconnecting where it left off; when the owner stays out of reach, the page stops.
  const follow = async (failures = 0): Promise<void> => {
    let opened = false
    const refused = await transport
      .events(store.getState().log.at(-1)?.v ?? 0, {
        open: () => {
          opened = true
          update({ link: 'live' })
        },
        entry: receive,
      })
      .catch(() => null)
    if (store.getState().link === 'stopped') return
    // A stream that opened starts the count again: only failures in a row stop the page.
    const failed = opened ? 0 : failures
    const wait = RETRY_MS[failed]
    if (refused || wait === undefined) return stop()
    update({ link: 'lost' })
    await transport.sleep(wait)
    return follow(failed + 1)
  }

  /** Loads the subject, then follows its log. */
  const start = async () => {
    const answer = await transport.subject().catch(() => null)
    if (!answer || (!answer.ok && fatal(answer.refused))) return stop()
    if (!answer.ok) return update({ link: 'refused', refusal: { ...answer.refused, ops: [] } })
    update({ slug: answer.value.slug, confirmed: answer.value.subject })
    await follow()
  }

  const dismiss = () => update({ refusal: null })

  return { store, start, send, revert, caughtUp, dismiss }
}
