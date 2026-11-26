// The owner against a model of what it promises (docs/format.md, "The log", "Idempotency", "Commit protocol"),
// on real files: random requests from three actors, retries, reused keys, failed appends, restarts and the
// residue of crashes. The model knows nothing of the operations: the engine judges them, and the model checks
// versions, keys, what is on disk and what the owner serves. Each invariant is named after formal/CommitProtocol.tla.
import { replay, type Actor } from '@aplat/engine'
import { afterEach, expect, test } from 'bun:test'
import * as fc from 'fast-check'
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { canonical } from './canonical.ts'
import { Ops, type RequestBody } from './schema.ts'
import { files, headOf, load, Owner } from './store.ts'
import { cleanup, fork, temporary } from './testing.ts'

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
    const answer = real.owner.handle(this.key === 'retry' && earlier ? earlier.actor : this.actor, { key, ...sent })
    delete process.env.APLAT_FAILPOINT
    const known = model.committed.findIndex((entry) => entry.key === key)
    if (known >= 0 && canonical(model.committed[known]?.body ?? null) === canonical(sent)) {
      expect(answer).toMatchObject({ ok: true, replayed: true, entry: { v: known + 1 } })
    } else if (known >= 0) {
      expect(answer).toMatchObject({ ok: false, refused: { error: 'key-reused' } })
    } else if (answer.ok) {
      expect(this.fails).toBe(false)
      expect(answer).toMatchObject({ replayed: false, entry: { v: version + 1, key } })
      model.committed.push({ key, body: sent, actor: this.actor })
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
