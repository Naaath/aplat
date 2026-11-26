// The races where a user's gesture could be lost or drawn twice: answers and entries in either order, a lost
// answer, a refusal. The owner is faked at the transport, so each test sets the order things arrive in.
import { expect, test } from 'bun:test'
import { parseId, replay, type Change, type Fork, type Id, type Op, type Subject } from '@aplat/engine'
import { createSync, type Answer, type Request, type Stored, type Transport } from './store.ts'

function id(raw: string): Id {
  const parsed = parseId(raw)
  if (!parsed) throw new Error(`${raw} is not an item id`)
  return parsed
}

const f1 = id('f1')
const ignore = () => {}

const FORK: Fork = {
  kind: 'fork',
  text: 'Does the filing leave without a manual step?',
  decidedBy: 'user',
  irreversible: false,
  premortem: null,
  recommended: null,
  chosen: null,
  branches: [
    { label: 'Yes', to: null },
    { label: 'No', to: null },
  ],
  at: null,
}

const entry = (v: number, actor: Stored['actor'], ops: Op[], patch: Change[], key = `k${v}`): Stored => ({
  formatVersion: 1,
  v,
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
const decided = (v: number, key: string) => entry(v, 'user', decide, [{ path: 'f1.chosen', from: null, to: 0 }], key)
const renamed = (v: number) =>
  entry(v, 'agent:a', [], [{ path: 'f1.text', from: FORK.text, to: 'Does the filing leave on its own?' }])

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

/** An owner whose every answer and entry the test releases by hand. */
function owner(log: Stored[]) {
  let subject: Subject = replay(log)
  const posted: Request[] = []
  const replies: ((answer: Answer<Stored> | Error) => void)[] = []
  let push: (entry: Stored) => void = ignore
  const transport: Transport = {
    subject: async () => ({ ok: true, value: subject }),
    post: (request) => {
      posted.push(request)
      return new Promise((resolve, reject) =>
        replies.push((answer) => (answer instanceof Error ? reject(answer) : resolve(answer))),
      )
    },
    events: (after, on) => {
      push = (one) => on.entry(one)
      on.open()
      log.filter((one) => one.v > after).forEach(push)
      return new Promise(ignore)
    },
    sleep: async () => {},
  }
  return {
    transport,
    posted,
    reply: async (index: number, answer: Answer<Stored> | Error) => {
      replies[index]?.(answer)
      await flush()
    },
    push: (one: Stored) => push(one),
    commit: (one: Stored) => {
      subject = replay([one], subject)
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
  sync.send(decide)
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
  sync.send(decide)
  const key = server.posted[0]?.key ?? ''
  server.push(decided(2, key))
  expect(sync.store.getState().pending).toEqual([])
  await server.reply(0, { ok: true, value: decided(2, key) })
  expect(sync.store.getState().pending).toEqual([])
  expect(fork().chosen).toBe(0)
})

test('a lost answer is retried with the same key, base, head and operations', async () => {
  const { server, sync, fork } = await started([created])
  sync.send(decide)
  await server.reply(0, new Error('connection reset'))
  expect(server.posted).toEqual([
    { key: expect.any(String), base: 1, head: 0, ops: decide },
    { key: server.posted[0]?.key, base: 1, head: 0, ops: decide },
  ])
  expect(fork().chosen).toBe(0)
})

test('a conflict drops the gesture, says why with the hint, and reloads the subject the agent changed', async () => {
  const { server, sync, fork } = await started([created])
  sync.send(decide)
  server.commit(renamed(2))
  const refused = { error: 'conflict', detail: { item: 'f1', v: 2, actor: 'agent:a' }, hint: 'agent:a changed f1.' }
  await server.reply(0, { ok: false, refused })
  expect(fork()).toMatchObject({ chosen: null, text: 'Does the filing leave on its own?' })
  expect(sync.store.getState().refusal).toEqual({ ...refused, ops: decide })
})
