// The races where a user's gesture could be lost, drawn twice, sent out of order or claimed when it did not land:
// answers and entries in either order, lost answers, refusals, a stream that drops, an owner that is gone. The
// owner is faked at the transport, so each test sets the order things arrive in.
import { expect, test } from 'bun:test'
import { parseId, replay, type Change, type Fork, type Id, type Op, type Ops, type Subject } from '@aplat/engine'
import { createSync, type Answer, type Refused, type Request, type Stored, type Transport } from './store.ts'

function id(raw: string): Id {
  const parsed = parseId(raw)
  if (!parsed) throw new Error(`${raw} is not an item id`)
  return parsed
}

const f1 = id('f1')

const FORK: Fork = {
  kind: 'fork',
  text: 'Does the filing leave without a manual step?',
  decidedBy: 'user',
  irreversible: false,
  premortem: null,
  opposite: null,
  tripwire: null,
  probe: null,
  recommended: null,
  chosen: null,
  branches: [
    { label: 'Yes', to: null },
    { label: 'No', to: null },
  ],
  at: null,
}

const entry = (v: number, actor: Stored['actor'], ops: Ops, patch: Change[], key = `k${v}`): Stored => ({
  formatVersion: 1,
  v,
  at: '2026-11-25T18:04:11.402Z',
  actor,
  key,
  base: v - 1,
  ops,
  patch,
})

const created = entry(
  1,
  'agent:a',
  [{ type: 'create', id: f1, item: FORK }],
  [{ path: 'f1.$item', from: null, to: FORK }],
)
const decide: Op[] = [{ type: 'decide', fork: f1, branch: 0 }]
const reopen: Op[] = [{ type: 'reopen', fork: f1 }]
const decided = (v: number, key: string) => entry(v, 'user', decide, [{ path: 'f1.chosen', from: null, to: 0 }], key)
const reopened = (v: number, key: string) => entry(v, 'user', reopen, [{ path: 'f1.chosen', from: 0, to: null }], key)
const renamed = (v: number) =>
  entry(v, 'agent:a', [], [{ path: 'f1.text', from: FORK.text, to: 'Does the filing leave on its own?' }])

const TOKEN: Refused = { error: 'forbidden', detail: { reason: 'token' }, hint: 'Send Authorization: Bearer <token>.' }

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

/** Runs `step` `times` times, each after the previous one settled. */
const inTurn = (times: number, step: (index: number) => Promise<unknown>) =>
  Array.from({ length: times }, (_, index) => index).reduce<Promise<unknown>>(
    (previous, index) => previous.then(() => step(index)),
    Promise.resolve(),
  )

/** An owner whose every answer, entry and stream the test releases by hand. */
function owner(log: Stored[]) {
  let subject: Answer<Subject> | Error | 'hang' = { ok: true, value: replay(log) }
  const posted: Request[] = []
  const replies: ((answer: Answer<Stored> | Error) => void)[] = []
  const afters: number[] = []
  let stream = { push: (_entry: Stored) => {}, end: (_refused: Refused | null | Error) => {} }
  const transport: Transport = {
    subject: async () => {
      if (subject === 'hang') return new Promise(() => {})
      if (subject instanceof Error) throw subject
      return subject.ok ? { ok: true, value: { slug: 'filing', subject: subject.value } } : subject
    },
    post: (request) => {
      posted.push(request)
      return new Promise((resolve, reject) =>
        replies.push((answer) => (answer instanceof Error ? reject(answer) : resolve(answer))),
      )
    },
    events: (after, on) => {
      afters.push(after)
      return new Promise((resolve, reject) => {
        stream = { push: on.entry, end: (refused) => (refused instanceof Error ? reject(refused) : resolve(refused)) }
        if (opens) {
          on.open()
          log.filter((one) => one.v > after).forEach(on.entry)
        }
      })
    },
    sleep: async () => {},
  }
  let opens = true
  return {
    transport,
    posted,
    afters,
    reply: async (index: number, answer: Answer<Stored> | Error) => {
      replies[index]?.(answer)
      await flush()
    },
    push: (one: Stored) => stream.push(one),
    /** Ends the stream: cleanly, with the owner's refusal, or with a failed connection. */
    end: async (how: Refused | null | Error) => {
      stream.end(how)
      await flush()
    },
    /** Whether the next streams open, or fail before opening as when the owner is gone. */
    reachable: (yes: boolean) => {
      opens = yes
    },
    /** What `/subject` answers next: a subject, a refusal, a failed connection, or nothing ever. */
    serve: (answer: Answer<Subject> | Error | 'hang') => {
      subject = answer
    },
    commit: (one: Stored) => {
      if (subject !== 'hang' && !(subject instanceof Error) && subject.ok)
        subject = { ok: true, value: replay([one], subject.value) }
    },
  }
}

async function started(log: Stored[]) {
  const server = owner(log)
  const sync = createSync(server.transport)
  void sync.start()
  await flush()
  const fork = (state = sync.store.getState().display): Fork => {
    const item = state.items[f1]
    if (item?.kind !== 'fork') throw new Error('f1 is not drawn')
    return item
  }
  return { server, sync, fork }
}

test('a decision stays drawn from the click until its entry arrives, even when the answer comes first', async () => {
  const { server, sync, fork } = await started([created])
  void sync.send(decide)
  expect(fork().chosen).toBe(0)

  // The agent's entry lands first: the decision is drawn on top of it.
  server.push(renamed(2))
  expect(fork()).toMatchObject({ chosen: 0, text: 'Does the filing leave on its own?' })

  const key = server.posted[0]?.key ?? ''
  await server.reply(0, { ok: true, value: decided(3, key) })
  expect(sync.store.getState().confirmed.version).toBe(2)
  expect(fork().chosen).toBe(0)

  server.push(decided(3, key))
  expect(sync.store.getState().pending).toEqual([])
  expect(fork(sync.store.getState().confirmed).chosen).toBe(0)
})

test('a decision whose entry arrives before its answer is drawn once, and the late answer changes nothing', async () => {
  const { server, sync, fork } = await started([created])
  void sync.send(decide)
  const key = server.posted[0]?.key ?? ''
  server.push(decided(2, key))
  expect(sync.store.getState().pending).toEqual([])
  await server.reply(0, { ok: true, value: decided(2, key) })
  expect(sync.store.getState().pending).toEqual([])
  expect(fork().chosen).toBe(0)
})

test('the same entry received twice is kept once', async () => {
  const { server, sync } = await started([created])
  server.push(renamed(2))
  server.push(renamed(2))
  server.push(created)
  expect(sync.store.getState().log.map((one) => one.v)).toEqual([1, 2])
})

test('gestures go one at a time, in order, each with the base and head of the moment the user made it', async () => {
  const { server, sync, fork } = await started([created])
  const first = sync.send(decide)
  const second = sync.send(reopen)
  expect(fork().chosen).toBeNull()
  await flush()
  expect(server.posted).toHaveLength(1)

  const key = server.posted[0]?.key ?? ''
  await server.reply(0, { ok: true, value: decided(2, key) })
  expect(await first).toBe(true)
  expect(server.posted).toEqual([
    { key, base: 1, head: 0, ops: decide },
    { key: expect.any(String), base: 1, head: 0, ops: reopen },
  ])
  await server.reply(1, { ok: true, value: reopened(3, server.posted[1]?.key ?? '') })
  expect(await second).toBe(true)
})

test('a queued gesture keeps the version the user saw, so an agent change it never saw conflicts with it', async () => {
  const { server, sync } = await started([created])
  void sync.send(decide)
  void sync.send(reopen)
  server.push(renamed(2))
  await server.reply(0, { ok: true, value: decided(3, server.posted[0]?.key ?? '') })
  expect(server.posted[1]).toMatchObject({ base: 1, ops: reopen })

  // After a conflict and the reload it brings, a gesture made before the reload still carries the old version.
  const refusedThenQueued = await started([created])
  void refusedThenQueued.sync.send(decide)
  void refusedThenQueued.sync.send(reopen)
  refusedThenQueued.server.commit(renamed(2))
  const refused = { error: 'conflict', detail: { item: 'f1', v: 2, actor: 'agent:a' }, hint: 'agent:a changed f1.' }
  await refusedThenQueued.server.reply(0, { ok: false, refused })
  expect(refusedThenQueued.sync.store.getState().confirmed.version).toBe(2)
  expect(refusedThenQueued.server.posted[1]).toMatchObject({ base: 1, ops: reopen })
})

test("each request's head is the user's latest entry, whether its answer or its entry came first", async () => {
  const { server, sync } = await started([created])
  void sync.send(decide)
  await server.reply(0, { ok: true, value: decided(2, server.posted[0]?.key ?? '') })
  void sync.send(reopen)
  await flush()
  expect(server.posted[1]).toMatchObject({ head: 2 })

  const key = server.posted[1]?.key ?? ''
  server.push(reopened(3, key))
  void sync.send(decide)
  await server.reply(1, { ok: true, value: reopened(3, key) })
  expect(server.posted[2]).toMatchObject({ head: 3 })
})

test('a lost answer is retried with the same key, base, head and operations', async () => {
  const { server, sync, fork } = await started([created])
  void sync.send(decide)
  await server.reply(0, new Error('connection reset'))
  expect(server.posted).toEqual([
    { key: expect.any(String), base: 1, head: 0, ops: decide },
    { key: server.posted[0]?.key, base: 1, head: 0, ops: decide },
  ])
  expect(fork().chosen).toBe(0)
})

test('an owner that never answers stops the page: the gesture is listed unsaved, no longer drawn, and nothing more is sent', async () => {
  const { server, sync, fork } = await started([created])
  const sent = sync.send(decide)
  await inTurn(6, (attempt) => server.reply(attempt, new Error('connection refused')))
  expect(await sent).toBe(false)
  expect(sync.store.getState()).toMatchObject({ link: 'stopped', unsaved: [{ ops: decide }] })
  expect(fork().chosen).toBeNull()
  expect(await sync.send(reopen)).toBe(false)
  expect(server.posted).toHaveLength(6)
})

test('a token the owner no longer knows stops the page at once, on a gesture or on the stream', async () => {
  const one = await started([created])
  void one.sync.send(decide)
  await one.server.reply(0, { ok: false, refused: TOKEN })
  expect(one.sync.store.getState()).toMatchObject({ link: 'stopped', unsaved: [{ ops: decide }], refusal: null })
  expect(one.server.posted).toHaveLength(1)

  const two = await started([created])
  await two.server.end(TOKEN)
  expect(two.sync.store.getState().link).toBe('stopped')
  expect(two.server.afters).toEqual([0])
})

test('a dropped stream reconnects after the last entry it holds; an owner out of reach in a row stops the page', async () => {
  const { server, sync } = await started([created])
  server.push(renamed(2))
  await server.end(new Error('stream cut'))
  expect(server.afters).toEqual([0, 2])
  expect(sync.store.getState().link).toBe('live')

  server.reachable(false)
  await server.end(null)
  const links: string[] = []
  await inTurn(5, async () => {
    links.push(sync.store.getState().link)
    await server.end(new Error('connection refused'))
  })
  expect(links).toEqual(['lost', 'lost', 'lost', 'lost', 'lost'])
  expect(sync.store.getState().link).toBe('stopped')
  expect(server.afters).toHaveLength(7)
})

test('a refusal stays until dismissed or replaced, and the refused gesture settles false', async () => {
  const { server, sync, fork } = await started([created])
  const unchanged = { error: 'invalid', detail: { reason: 'unchanged' }, hint: 'The request changes nothing.' }
  const refused = sync.send(decide)
  await server.reply(0, { ok: false, refused: unchanged })
  expect(await refused).toBe(false)
  expect(fork().chosen).toBeNull()

  const accepted = sync.send(reopen)
  expect(sync.store.getState().refusal).toEqual({ ...unchanged, ops: decide })
  await server.reply(1, { ok: true, value: reopened(2, server.posted[1]?.key ?? '') })
  expect(await accepted).toBe(true)
  expect(sync.store.getState().refusal).toEqual({ ...unchanged, ops: decide })
  sync.dismiss()
  expect(sync.store.getState().refusal).toBeNull()
})

test('a conflict drops the gesture, says why with the hint, and reloads the subject the agent changed', async () => {
  const { server, sync, fork } = await started([created])
  void sync.send(decide)
  server.commit(renamed(2))
  const refused = { error: 'conflict', detail: { item: 'f1', v: 2, actor: 'agent:a' }, hint: 'agent:a changed f1.' }
  await server.reply(0, { ok: false, refused })
  expect(fork()).toMatchObject({ chosen: null, text: 'Does the filing leave on its own?' })
  expect(sync.store.getState().refusal).toEqual({ ...refused, ops: decide })
})

test('an undo is drawn once the owner holds it, and its refusal goes to the caller, not to the notice', async () => {
  const { server, sync, fork } = await started([created, decided(2, 'k2')])
  const undone = sync.revert('undo', 2)
  expect(fork().chosen).toBe(0)
  await server.reply(0, {
    ok: true,
    value: entry(
      3,
      'user',
      [{ type: 'undo', v: 2 }],
      [{ path: 'f1.chosen', from: 0, to: null }],
      server.posted[0]?.key,
    ),
  })
  expect(await undone).toBe('saved')
  server.push(
    entry(3, 'user', [{ type: 'undo', v: 2 }], [{ path: 'f1.chosen', from: 0, to: null }], server.posted[0]?.key),
  )
  expect(fork().chosen).toBeNull()

  const refused = { error: 'conflict', detail: { item: 'f1', v: 4, actor: 'agent:a' }, hint: 'agent:a changed f1.' }
  const redone = sync.revert('redo', 3)
  await server.reply(1, { ok: false, refused })
  expect(await redone).toEqual(refused)
  expect(sync.store.getState().refusal).toBeNull()
})

test('a reload that never answers after a conflict holds back no later gesture', async () => {
  const { server, sync } = await started([created])
  void sync.send(decide)
  const next = sync.send(reopen)
  server.serve('hang')
  const refused = { error: 'conflict', detail: { item: 'f1', v: 2, actor: 'agent:a' }, hint: 'agent:a changed f1.' }
  await server.reply(0, { ok: false, refused })
  expect(server.posted[1]).toMatchObject({ ops: reopen })
  await server.reply(1, { ok: true, value: reopened(2, server.posted[1]?.key ?? '') })
  expect(await next).toBe(true)
})

test('a reload never takes the subject back to an older version', async () => {
  const { server, sync, fork } = await started([created])
  server.push(renamed(2))
  void sync.send(decide)
  const refused = { error: 'conflict', detail: { item: 'f1', v: 2, actor: 'agent:a' }, hint: 'agent:a changed f1.' }
  await server.reply(0, { ok: false, refused })
  expect(sync.store.getState().confirmed.version).toBe(2)
  expect(fork().text).toBe('Does the filing leave on its own?')
})

test('a first load the owner refuses is shown: refused with its hint, or stopped when the owner is gone', async () => {
  const missing = owner([created])
  const refusal = { error: 'forbidden', detail: { reason: 'no-token' }, hint: 'Open the URL aplat open printed.' }
  missing.serve({ ok: false, refused: refusal })
  const one = createSync(missing.transport)
  await one.start()
  expect(one.store.getState()).toMatchObject({ link: 'refused', refusal })

  const gone = owner([created])
  gone.serve(new Error('connection refused'))
  const two = createSync(gone.transport)
  await two.start()
  expect(two.store.getState().link).toBe('stopped')

  const restarted = owner([created])
  restarted.serve({ ok: false, refused: TOKEN })
  const three = createSync(restarted.transport)
  await three.start()
  expect(three.store.getState().link).toBe('stopped')
})
