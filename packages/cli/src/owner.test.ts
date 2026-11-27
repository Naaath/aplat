// The owner against a model of what it promises (docs/format.md, "The log", "Idempotency", "Commit protocol"),
// on real files: random requests from three actors, retries, reused keys, failed appends, restarts and the
// residue of crashes. The model knows nothing of the operations: the engine judges them, and the model checks
// versions, keys, what is on disk and what the owner serves. Each invariant is named after formal/CommitProtocol.tla.
import { replay, type Actor } from '@aplat/engine'
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import * as fc from 'fast-check'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { canonical } from './canonical.ts'
import { Ops, type RequestBody } from './schema.ts'
import { files, headOf, load, Owner } from './store.ts'
import { cleanup, fork, temporary } from './testing.ts'

// The commit protocol property runs a hundred random sequences on real files: a loaded machine needs more than the
// default 5 s.
setDefaultTimeout(60_000)
afterEach(cleanup)

const ACTORS: Actor[] = ['user', 'agent:a', 'agent:b']

// Requests the engine accepts or refuses depending on what came before.
const POOL = [
  [{ type: 'create', id: 'o1', item: { kind: 'outcome', text: 'API filing' } }],
  [{ type: 'create', id: 'o2', item: { kind: 'outcome', text: 'Manual filing' } }],
  [{ type: 'create', id: 'f1', item: fork('Without a manual step?', 'o1', 'o2') }],
  [{ type: 'set', path: 'f1.text', value: 'Does the filing leave on its own?' }],
  [{ type: 'set', path: 'title', value: 'Filing' }],
  [{ type: 'set', path: 'title', value: 'Automatic filing' }],
  [{ type: 'delete', id: 'o1' }],
  [{ type: 'connect', fork: 'f1', branch: 1, to: null }],
  [{ type: 'decide', fork: 'f1', branch: 0 }],
  [{ type: 'reopen', fork: 'f1' }],
  [{ type: 'create', id: 'n1', item: { kind: 'note', text: 'Source: a call', on: 'f1' } }],
  [{ type: 'done' }],
].map((ops) => Ops.parse(ops))

type Body = Omit<RequestBody, 'key'>
type Model = { committed: { key: string; body: Body; actor: Actor }[]; keys: number }
type Real = { dir: string; owner: Owner }

const start = (dir: string): Owner => {
  const started = Owner.start(dir, 's')
  if (!started.ok) throw new Error(`the owner did not start: ${JSON.stringify(started.refused)}`)
  return started.owner
}

const lines = (dir: string) => readFileSync(files(dir).log, 'utf8').split('\n').filter(Boolean)

/** The promises that hold between any two commands. */
function holds(model: Model, real: Real): void {
  const onDisk = lines(real.dir).map((line) => JSON.parse(line))
  // NoGapNoDuplicate and AnsweredEntriesSurvive: the log is the committed entries, numbered from 1.
  expect(onDisk.map((entry) => entry.v)).toEqual(model.committed.map((_, index) => index + 1))
  // KeyCommittedOnce.
  expect(onDisk.map((entry) => entry.key)).toEqual(model.committed.map(({ key }) => key))
  // ServedSubjectIsReplay.
  expect(canonical(real.owner.subject)).toBe(canonical(replay(onDisk)))
}

type Sending = { actor: Actor; ops: number; stale: number; key: 'fresh' | 'retry' | 'reuse'; fails: boolean }

class Send implements fc.Command<Model, Real> {
  readonly actor: Actor
  readonly ops: number
  readonly stale: number
  readonly key: Sending['key']
  readonly fails: boolean
  constructor({ actor, ops, stale, key, fails }: Sending) {
    this.actor = actor
    this.ops = ops
    this.stale = stale
    this.key = key
    this.fails = fails
  }
  check = () => true
  run(model: Model, real: Real): void {
    const version = model.committed.length
    const base = version - (this.stale % (version + 1))
    const body: Body = { base, head: headOf(real.owner.entries, this.actor, base), ops: POOL[this.ops] ?? [] }
    const earlier = model.committed[this.stale % Math.max(1, model.committed.length)]
    const sent = this.key === 'retry' && earlier ? earlier.body : body
    const key = this.key !== 'fresh' && earlier ? earlier.key : `k${(model.keys += 1)}`
    if (this.fails) process.env.APLAT_FAILPOINT = 'append-fails'
    // A retry may come from the actor that sent the request or from another one: the actor is drawn at random.
    const actor = this.actor
    const answer = real.owner.handle(actor, { key, ...sent })
    delete process.env.APLAT_FAILPOINT
    const known = model.committed.findIndex((entry) => entry.key === key)
    const mine = model.committed[known]?.actor === actor
    if (known >= 0 && mine && canonical(model.committed[known]?.body ?? null) === canonical(sent)) {
      expect(answer).toMatchObject({ ok: true, replayed: true, entry: { v: known + 1 } })
    } else if (known >= 0) {
      expect(answer).toMatchObject({ ok: false, refused: { error: 'key-reused' } })
    } else if (answer.ok) {
      expect(this.fails).toBe(false)
      expect(answer).toMatchObject({ replayed: false, entry: { v: version + 1, key } })
      model.committed.push({ key, body: sent, actor })
    } else {
      expect(['conflict', 'invalid', 'forbidden', ...(this.fails ? ['io'] : [])]).toContain(answer.refused.error)
    }
    holds(model, real)
  }
  toString = () =>
    `send(${this.actor}, ${this.ops}, stale ${this.stale}, ${this.key}${this.fails ? ', append fails' : ''})`
}

/** The owner stops, the files are left as a crash or a hand would leave them, and a new owner starts. */
type Residue = 'none' | 'torn' | 'lagging' | 'missing' | 'broken' | 'edited'

class Restart implements fc.Command<Model, Real> {
  readonly residue: Residue
  readonly at: number
  constructor(residue: Residue, at: number) {
    this.residue = residue
    this.at = at
  }
  check = () => true
  run(model: Model, real: Real): void {
    real.owner.close()
    const { log, snapshot } = files(real.dir)
    const onDisk = lines(real.dir).map((line) => JSON.parse(line))
    if (this.residue === 'torn') appendFileSync(log, '{"formatVersion":1,"v":')
    if (this.residue === 'lagging')
      writeFileSync(snapshot, JSON.stringify(replay(onDisk.slice(0, this.at % (onDisk.length + 1)))))
    if (this.residue === 'missing') rmSync(snapshot)
    if (this.residue === 'broken') writeFileSync(snapshot, '{"version":')
    if (this.residue === 'edited') {
      writeFileSync(snapshot, JSON.stringify({ ...replay(onDisk), title: 'Edited by hand' }))
      // ServedSubjectIsReplay: the owner refuses to serve a snapshot the log does not give.
      expect(Owner.start(real.dir, 's')).toMatchObject({
        ok: false,
        refused: { error: 'edited', detail: { paths: ['title'] } },
      })
      rmSync(snapshot)
    }
    real.owner = start(real.dir)
    expect(load(real.dir)).toMatchObject({ ok: true })
    holds(model, real)
  }
  toString = () => `restart(${this.residue}, ${this.at})`
}

const commands = [
  fc
    .record({
      actor: fc.constantFrom(...ACTORS),
      ops: fc.nat(POOL.length - 1),
      stale: fc.nat(3),
      key: fc.constantFrom<Sending['key']>('fresh', 'fresh', 'fresh', 'retry', 'reuse'),
      fails: fc.nat(6).map((roll) => roll === 0),
    })
    .map((sending) => new Send(sending)),
  fc
    .tuple(fc.constantFrom<Residue>('none', 'torn', 'lagging', 'missing', 'broken', 'edited'), fc.nat(9))
    .map(([residue, at]) => new Restart(residue, at)),
]

test('the owner keeps the commit protocol over random requests, failed appends, restarts and crash residue', () => {
  fc.assert(
    fc.property(fc.commands(commands, { maxCommands: 30 }), (sequence) => {
      const dir = join(temporary(), 's')
      mkdirSync(dir)
      writeFileSync(files(dir).log, '')
      const real: Real = { dir, owner: start(dir) }
      try {
        fc.modelRun(() => ({ model: { committed: [], keys: 0 }, real }), sequence)
      } finally {
        real.owner.close()
      }
    }),
    { numRuns: 100 },
  )
})

/** A new subject's folder, with its empty log. */
function subject(): string {
  const dir = join(temporary(), 's')
  mkdirSync(dir)
  writeFileSync(files(dir).log, '')
  return dir
}

const titled = (key: string, base: number, title: string) => ({
  key,
  base,
  head: 0,
  ops: [{ type: 'set', path: 'title', value: title }],
})

test('a key another actor committed is refused with key-reused, never answered with their entry', () => {
  const owner = start(subject())
  expect(owner.handle('user', { key: 'done', base: 0, head: 0, ops: [{ type: 'done' }] })).toMatchObject({ ok: true })
  // The same body under the user's key: replaying it would hand the agent the user's entry and skip user-only.
  expect(owner.handle('agent:a', { key: 'done', base: 0, head: 0, ops: [{ type: 'done' }] })).toMatchObject({
    ok: false,
    refused: { error: 'key-reused', detail: { key: 'done', v: 1 } },
  })
  owner.close()
})

test('a head past the version is refused with invalid before the key or the engine, and writes nothing', () => {
  const dir = subject()
  const owner = start(dir)
  expect(owner.handle('agent:a', { ...titled('k', 0, 'Filing'), head: 1 })).toMatchObject({
    ok: false,
    refused: { error: 'invalid', detail: { reason: 'head-ahead', head: 1, version: 0 } },
  })
  expect(lines(dir)).toEqual([])
  owner.close()
})

test('a request is parsed once, by the owner: an empty key or a value nested too deep is invalid, never a crash', () => {
  const dir = subject()
  const owner = start(dir)
  expect(owner.handle('agent:a', titled('', 0, 'Filing'))).toMatchObject({
    ok: false,
    refused: { error: 'invalid', detail: { reason: 'malformed', issues: [{ at: 'key' }] } },
  })
  const deep = JSON.parse(`${'['.repeat(20_000)}${']'.repeat(20_000)}`)
  expect(
    owner.handle('agent:a', { key: 'k', base: 0, head: 0, ops: [{ type: 'set', path: 'title', value: deep }] }),
  ).toMatchObject({
    ok: false,
    refused: {
      error: 'invalid',
      detail: { reason: 'malformed', issues: [{ at: expect.stringMatching(/^ops\.0\.value\.0/) }] },
    },
  })
  expect(lines(dir)).toEqual([])
  owner.close()
})

test('every request leaves a line in requests.jsonl, and a request log that cannot be written fails no request', () => {
  const dir = subject()
  const owner = start(dir)
  expect(owner.handle('agent:a', titled('k1', 0, 'Filing'))).toMatchObject({ ok: true })
  expect(owner.handle('agent:a', titled('k2', 1, 'Filing'))).toMatchObject({ ok: false })
  const logged = readFileSync(files(dir).requests, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  expect(logged).toMatchObject([
    { actor: 'agent:a', key: 'k1', base: 0, ops: ['set'], v: 1, replayed: false },
    { actor: 'agent:a', key: 'k2', base: 1, ops: ['set'], error: 'invalid' },
  ])
  rmSync(files(dir).requests)
  mkdirSync(files(dir).requests)
  expect(owner.handle('agent:a', titled('k3', 1, 'Automatic filing'))).toMatchObject({ ok: true, entry: { v: 2 } })
  expect(lines(dir)).toHaveLength(2)
  owner.close()
})

test('when cutting a failed append back fails too, the owner writes nothing more, and the next start cuts the tail', () => {
  const dir = subject()
  const owner = start(dir)
  expect(owner.handle('agent:a', titled('k1', 0, 'Filing'))).toMatchObject({ ok: true })
  process.env.APLAT_FAILPOINT = 'cut-fails'
  const failed = owner.handle('agent:a', titled('k2', 1, 'Automatic filing'))
  delete process.env.APLAT_FAILPOINT
  expect(failed).toMatchObject({ ok: false, refused: { error: 'io' } })
  // The torn line is still there: a later entry would be glued to it, so every request is refused.
  expect(owner.handle('agent:a', titled('k3', 1, 'Manual filing'))).toMatchObject({
    ok: false,
    refused: { error: 'io', hint: expect.stringContaining('restart') },
  })
  owner.close()
  const next = start(dir)
  expect(next.handle('agent:a', titled('k3', 1, 'Manual filing'))).toMatchObject({ ok: true, entry: { v: 2 } })
  expect(load(dir)).toMatchObject({ ok: true })
  next.close()
})

test('once closed, the owner refuses every request with no-owner and writes nothing', () => {
  const dir = subject()
  const owner = start(dir)
  owner.close()
  expect(owner.handle('agent:a', titled('k', 0, 'Filing'))).toMatchObject({ ok: false, refused: { error: 'no-owner' } })
  expect(lines(dir)).toEqual([])
})

test('the lock is never free while server.json names a server, so an old owner never removes a new one', async () => {
  const dir = subject()
  const ready = join(dir, 'ready')
  const stop = join(dir, 'stop')
  // Another process takes the lock whenever it is free, as the next owner would, and counts the server.json it finds.
  const taker = Bun.spawn(
    [
      process.execPath,
      '-e',
      `import { existsSync, writeFileSync } from 'node:fs'
      import { tryLock, unlock } from '${join(import.meta.dir, 'flock.ts')}'
      let taken = 0
      let found = 0
      writeFileSync('${ready}', '')
      while (!existsSync('${stop}')) {
        const lock = tryLock('${files(dir).lock}')
        if (lock === null) continue
        taken += 1
        if (existsSync('${files(dir).server}')) found += 1
        unlock(lock)
      }
      console.log(JSON.stringify({ taken, found }))`,
    ],
    { stdout: 'pipe' },
  )
  const output = new Response(taker.stdout).text()
  // Only the closes the taker can race count.
  for (let closed = 0; closed < 300;) {
    const started = Owner.start(dir, 's')
    if (!started.ok) continue
    // What `aplat serve` writes once it listens.
    writeFileSync(files(dir).server, '{}')
    started.owner.close()
    if (existsSync(ready)) closed += 1
  }
  writeFileSync(stop, '')
  const { taken, found } = JSON.parse(await output)
  expect(taken).toBeGreaterThan(0)
  expect(found).toBe(0)
})
