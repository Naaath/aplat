// Properties named after the invariants of docs/format.md and of the TLA+ models in formal/, checked on random
// sessions of the real operations. Each oracle is written from the format's sentence, not from the engine. The laws
// of the decision aids close the file.
import { expect, setDefaultTimeout, test } from 'bun:test'
import * as fc from 'fast-check'
import { evaluate, type Evaluation } from './evaluate.ts'
import { itemsOf, live, projection, rejected } from './graph.ts'
import { broken } from './invariants.ts'
import {
  empty,
  type Actor,
  type BranchIndex,
  type Entry,
  type Fork,
  type Id,
  type Item,
  type Op,
  type Ops,
  type Revert,
  type Subject,
} from './model.ts'
import { applyOps } from './operations.ts'
import { applyPatch, replay, same } from './patch.ts'
import { ranking } from './ranking.ts'
import { closes } from './report.ts'
import { changesNothing } from './reduce.ts'
import { create, danger, fork, id, note, outcome, path, session } from './testing.ts'
import { isRevert, stacks } from './undo.ts'

// Each property runs hundreds of random sessions: a loaded machine needs more than the default 5 s.
setDefaultTimeout(60_000)

const forks = ['f1', 'f2', 'f3', 'f4'].map(id)
const ids = [...forks, ...['o1', 'o2', 'o3', 'n1', 'd1', 'fr1'].map(id)]
const anId = fc.constantFrom(...ids)
const aTarget = fc.option(anId, { nil: null, freq: 2 })
const aBranch = fc.constantFrom<BranchIndex>(0, 1)
const aText = fc.constantFrom('', '  ', 'Six months on, it failed.', 'Yes')
const aPoint = fc.option(fc.record({ x: fc.integer({ min: 0, max: 2 }), y: fc.integer({ min: 0, max: 2 }) }), {
  nil: null,
})
const aSize = fc.option(fc.record({ w: fc.constantFrom(200, 520), h: fc.constantFrom(76, 300) }), { nil: null })

const aFork = fc
  .record({
    yes: aTarget,
    no: aTarget,
    decidedBy: fc.constantFrom<Fork['decidedBy']>('user', 'user', 'world'),
    irreversible: fc.boolean(),
    premortem: fc.option(aText, { nil: null }),
    opposite: fc.option(aText, { nil: null }),
    tripwire: fc.option(aText, { nil: null }),
    probe: fc.option(aText, { nil: null }),
    recommended: fc.option(aBranch, { nil: null }),
  })
  .map(({ yes, no, ...fields }) => fork('Leave alone?', yes, no, fields))

// Each id keeps one kind, mostly, so that random sessions build subjects that grow.
const aCreate: fc.Arbitrary<Op> = fc.oneof(
  { weight: 4, arbitrary: fc.tuple(fc.constantFrom(...forks), aFork).map(([raw, item]) => create(raw, item)) },
  { weight: 2, arbitrary: fc.constantFrom('o1', 'o2', 'o3').map((raw) => create(raw, outcome('Manual filing'))) },
  { weight: 1, arbitrary: anId.map((on) => create('n1', note(on, '3 schools out of 4'))) },
  { weight: 1, arbitrary: anId.map((on) => create('d1', danger(on, 'Cannot be recalled'))) },
  { weight: 1, arbitrary: aSize.map((size) => create('fr1', { kind: 'frame', text: 'Track', at: null, size })) },
  { weight: 1, arbitrary: fc.tuple(anId, aFork).map(([raw, item]) => create(raw, item)) },
)

const aLater = fc.record({ text: aText, revisitWhen: aText })

// Every settable field, the title and the framing included, with values of its type.
const aSet: fc.Arbitrary<Op> = fc
  .oneof(
    fc
      .tuple(fc.constantFrom(...forks), fc.constantFrom('user', 'world'))
      .map(([f, value]) => [`${f}.decidedBy`, value] as const),
    fc.tuple(fc.constantFrom(...forks), fc.boolean()).map(([f, value]) => [`${f}.irreversible`, value] as const),
    fc
      .tuple(fc.constantFrom(...forks), fc.option(aText, { nil: null }))
      .map(([f, value]) => [`${f}.premortem`, value] as const),
    fc
      .tuple(fc.constantFrom(...forks), fc.option(aText, { nil: null }))
      .map(([f, value]) => [`${f}.opposite`, value] as const),
    fc
      .tuple(fc.constantFrom(...forks), fc.option(aText, { nil: null }))
      .map(([f, value]) => [`${f}.tripwire`, value] as const),
    fc
      .tuple(fc.constantFrom(...forks), fc.option(aText, { nil: null }))
      .map(([f, value]) => [`${f}.probe`, value] as const),
    fc
      .tuple(fc.constantFrom(...forks), fc.option(aBranch, { nil: null }))
      .map(([f, value]) => [`${f}.recommended`, value] as const),
    fc
      .tuple(fc.constantFrom(...forks), aBranch, aText)
      .map(([f, branch, value]) => [`${f}.branches.${branch}.label`, value] as const),
    fc.tuple(fc.constantFrom('n1', 'd1'), aTarget).map(([x, value]) => [`${x}.on`, value] as const),
    fc.tuple(anId, aText).map(([x, value]) => [`${x}.text`, value] as const),
    { weight: 2, arbitrary: fc.tuple(anId, aPoint).map(([x, value]) => [`${x}.at`, value] as const) },
    aSize.map((value) => ['fr1.size', value] as const),
    fc.tuple(fc.constantFrom('title', 'framing.destination'), aText),
    fc.tuple(fc.constantFrom('framing.given', 'framing.excluded'), fc.array(aText, { maxLength: 2 })),
    fc.array(aLater, { maxLength: 2 }).map((value) => ['framing.later', value] as const),
  )
  .map(([raw, value]): Op => ({ type: 'set', path: path(raw), value }))

const anOp: fc.Arbitrary<Op> = fc.oneof(
  { weight: 3, arbitrary: aCreate },
  anId.map((raw): Op => ({ type: 'delete', id: raw })),
  fc
    .tuple(fc.constantFrom(...forks), aBranch, aTarget)
    .map(([f, branch, to]): Op => ({ type: 'connect', fork: f, branch, to })),
  {
    weight: 2,
    arbitrary: fc
      .tuple(fc.constantFrom(...forks), aBranch)
      .map(([f, branch]): Op => ({ type: 'decide', fork: f, branch })),
  },
  fc.constantFrom(...forks).map((f): Op => ({ type: 'reopen', fork: f })),
  { weight: 3, arbitrary: aSet },
  fc.constant<Op>({ type: 'done' }),
)

// An undo or a redo picks its entry when it is sent: `pick` counts down from the top of the actor's stack, and an
// empty stack sends a `v` off it.
type Step = { actor: Actor; ops: Op[] | Revert['type']; lag: number; pick?: number }
// A request that re-points a branch and decides on it, the gesture a decision on what it reaches depends on.
const aConnectThenDecide = fc.tuple(fc.constantFrom(...forks), aBranch, aTarget).map(([f, branch, to]): Op[] => [
  { type: 'connect', fork: f, branch, to },
  { type: 'decide', fork: f, branch },
])

const aStep: fc.Arbitrary<Step> = fc.record({
  actor: fc.constantFrom<Actor>('user', 'agent:a', 'agent:b'),
  ops: fc.oneof(
    { weight: 2, arbitrary: anOp.map((op) => [op]) },
    { weight: 2, arbitrary: fc.array(anOp, { minLength: 2, maxLength: 4 }) },
    aConnectThenDecide,
    { weight: 2, arbitrary: fc.constantFrom<Revert['type']>('undo', 'undo', 'redo') },
  ),
  lag: fc.oneof(fc.constant(0), fc.nat({ max: 6 })),
  pick: fc.oneof(fc.constant(0), fc.nat({ max: 3 })),
})
const aSession = fc.array(aStep, { minLength: 5, maxLength: 40 })

// Sessions where undo matters: three actors on a few shared paths and boxes, decisions on f1, notes and dangers on
// its context, and frequent undos and redos, from lagging bases.
const anUndoOp: fc.Arbitrary<Op[] | Revert['type']> = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom<Revert['type']>('undo', 'undo', 'redo') },
  fc
    .tuple(fc.constantFrom('f1.text', 'f2.text', 'o1.text', 'title'), fc.constantFrom('A', 'B'))
    .map(([raw, value]): Op[] => [{ type: 'set', path: path(raw), value }]),
  fc
    .tuple(fc.constantFrom('f1.at', 'o1.at'), fc.nat({ max: 1 }))
    .map(([raw, x]): Op[] => [{ type: 'set', path: path(raw), value: { x, y: 0 } }]),
  fc.constantFrom<Op[]>(
    [create('d2', danger('f2', 'Some funders reject batch files'))],
    [create('n2', note('f1', 'Ask the bursar'))],
    [{ type: 'delete', id: id('d1') }],
    [{ type: 'connect', fork: id('f2'), branch: 0, to: id('o1') }],
  ),
  { weight: 2, arbitrary: aBranch.map((branch): Op[] => [{ type: 'decide', fork: id('f1'), branch }]) },
  fc.constant<Op[]>([{ type: 'reopen', fork: id('f1') }]),
)
const anUndoSession = fc.array(
  fc.record({
    actor: fc.constantFrom<Actor>('user', 'user', 'agent:a', 'agent:b'),
    ops: anUndoOp,
    lag: fc.nat({ max: 4 }),
    pick: fc.nat({ max: 2 }),
  }),
  { minLength: 4, maxLength: 20 },
)

// Every session starts from a subject of every kind: f1 to f2 or o2, f2 to f3 or o1, f3 (irreversible) to o1 or o2,
// a note, a danger and a frame.
const START: Op[] = [
  create('o1', outcome('Manual filing')),
  create('o2', outcome('API filing')),
  create('f3', fork('Is the API stable?', 'o1', 'o2', { irreversible: true })),
  create('f2', fork('Does every funder have an API?', 'f3', 'o1')),
  create('f1', fork('Does the filing leave without a manual step?', 'f2', 'o2')),
  create('o3', outcome('Courier')),
  create('f4', fork('Does the funder accept paper?', 'o3', null)),
  create('n1', note('f1', '3 schools out of 4 ask for it')),
  create('d1', danger('f2', 'A filing cannot be recalled')),
  create('fr1', {
    kind: 'frame',
    text: 'Track: the school keeps control',
    at: { x: 0, y: 0 },
    size: { w: 520, h: 300 },
  }),
]

/** One request of a session: who sent what on which base, the subject before it, and the answer. */
type Turn = {
  actor: Actor
  ops: Ops
  base: number
  before: Subject
  after: Subject | null
  answer: Evaluation
  log: Entry[]
}

function reverting(log: readonly Entry[], actor: Actor, type: Revert['type'], pick: number): [Revert] {
  const stack = stacks(log, actor)[type]
  const v = stack.at(-1 - (pick % Math.max(1, stack.length))) ?? 1 + (pick % Math.max(1, log.length))
  return [{ type, v }]
}

/** Plays the steps; each request's base lags behind the current version, never before its actor's last base. */
function play(steps: Step[], each: (turn: Turn) => void = () => {}) {
  const s = session(START)
  const last = new Map<Actor, number>()
  for (const { actor, ops: planned, lag, pick = 0 } of steps) {
    const before = s.subject
    const base = Math.max(last.get(actor) ?? 0, before.version - lag)
    const log = [...s.log]
    const ops = typeof planned === 'string' ? reverting(log, actor, planned, pick) : planned
    const answer = s.send(actor, ops, base)
    if (answer.ok) last.set(actor, base)
    each({ actor, ops, base, before, after: answer.ok ? s.subject : null, answer, log })
  }
  return s
}

/** Holds `rule` on every request of every random session. */
function always(rule: (turn: Turn) => void, sessions = aSession) {
  fc.assert(
    fc.property(sessions, (steps) => {
      play(steps, rule)
    }),
    { numRuns: 300 },
  )
}

const forksIn = (subject: Subject) =>
  Object.entries(subject.items).filter((entry): entry is [Id, Fork] => entry[1].kind === 'fork')

// `two-branches` has no property: the type of a fork's `branches` holds exactly two, so no session can break it.

/** Holds `rule` on the subject after every accepted request of every random session. */
function holds(rule: (subject: Subject) => boolean) {
  always(({ after }) => expect(after === null || rule(after)).toBe(true))
}

test('no-dangling: every to names an existing fork or outcome, every on an existing item', () => {
  holds((subject) =>
    Object.values(subject.items).every((item) => {
      if (item.kind === 'fork') {
        return item.branches.every(
          ({ to }) => to === null || ['fork', 'outcome'].includes(subject.items[to]?.kind ?? ''),
        )
      }
      return !('on' in item) || item.on === null || item.on in subject.items
    }),
  )
})

const next = (subject: Subject, x: Id): Id[] => {
  const item = subject.items[x]
  return item?.kind === 'fork' ? item.branches.flatMap(({ to }) => (to ? [to] : [])) : []
}

const returns = (subject: Subject, from: Id) => {
  const reached = next(subject, from)
  for (const x of reached) reached.push(...next(subject, x).filter((to) => !reached.includes(to)))
  return reached.includes(from)
}

test('no-cycle: no path through branches returns to a fork it left', () => {
  holds((subject) => forksIn(subject).every(([f]) => !returns(subject, f)))
})

test('world-undecided: a world fork has chosen and recommended equal to null', () => {
  holds((subject) =>
    forksIn(subject).every(([, f]) => f.decidedBy === 'user' || (f.chosen === null && f.recommended === null)),
  )
})

test('premortem: a decided irreversible fork has a non-empty premortem', () => {
  holds((subject) =>
    forksIn(subject).every(([, f]) => !f.irreversible || f.chosen === null || (f.premortem ?? '').trim() !== ''),
  )
})

const content = ({ title, framing, items }: Subject) => ({ title, framing, items })

test('the subject the invariants judged is the subject the log gives', () => {
  always(({ ops, before, after }) => {
    if (!after || isRevert(ops)) return
    const applied = applyOps(before, ops)
    expect('subject' in applied && content(applied.subject)).toEqual(content(after))
  })
})

test('unchanged: an accepted request changes the subject, a lone done aside', () => {
  always(({ ops, before, after }) => {
    if (after && (ops.length !== 1 || ops[0]?.type !== 'done')) expect(content(after)).not.toEqual(content(before))
  })
})

test('ServedSubjectIsReplay: the log replays to the subject at each version, and each patch rewinds to the one before', () => {
  fc.assert(
    fc.property(aSession, (steps) => {
      const { log } = play(steps)
      const versions = [replay([]), ...log.map((_, v) => replay(log.slice(0, v + 1)))]
      expect(versions.map((subject) => subject.version)).toEqual([0, ...log.map((entry) => entry.v)])
      const rewound = log.map(({ patch }, v) =>
        applyPatch(
          versions[v + 1] ?? replay([]),
          patch.toReversed().map((c) => ({ path: c.path, from: c.to, to: c.from })),
        ),
      )
      expect(rewound.map(content)).toEqual(versions.slice(0, -1).map(content))
    }),
  )
})

test('a refused request changes nothing, and evaluating never touches the subject it reads', () => {
  fc.assert(
    fc.property(aSession, aStep, (steps, { actor, ops, pick = 0 }) => {
      const { log, subject } = play(steps)
      const copy = structuredClone({ log, subject })
      evaluate(subject, log, actor, { base: 0, ops: typeof ops === 'string' ? reverting(log, actor, ops, pick) : ops })
      expect({ log, subject }).toEqual(copy)
    }),
  )
})

// formal/Conflicts.tla, "Properties". What an actor saw is the subject at its base, with its own entries since.
const seen = ({ log, actor, base }: Turn) =>
  log
    .filter((entry) => entry.v > base && entry.actor === actor)
    .reduce((subject, entry) => applyPatch(subject, entry.patch), replay(log.slice(0, base)))

const context = (subject: Subject, start: Id) => {
  const found = [start]
  for (const x of found) found.push(...next(subject, x).filter((to) => !found.includes(to)))
  return found
}
const attachedTo = (subject: Subject, among: string[]) =>
  Object.entries(subject.items).flatMap(([x, item]) =>
    'on' in item && item.on !== null && among.includes(item.on) ? [x] : [],
  )

// Positions carry no meaning, so the views leave them out.
const unplaced = (item: Item | undefined) => {
  if (!item) return null
  const { at: _at, ...rest } = item
  return 'size' in rest ? { ...rest, size: null } : rest
}
const view = (subject: Subject, among: string[]) =>
  Object.fromEntries(
    Object.entries(subject.items).flatMap(([x, item]) => (among.includes(x) ? [[x, unplaced(item)]] : [])),
  )

/**
 * Each decision of an accepted user request: its fork, the subject it landed on and the one the user saw, both after
 * the operations before it in the request. An undo or a redo that puts a branch back in `chosen` lands a decision.
 */
const decisions = (turn: Turn): [Id, Subject, Subject][] => {
  if (!turn.answer.ok || turn.actor !== 'user') return []
  const { ops } = turn
  if (isRevert(ops)) {
    const { patch } = turn.answer
    const [landed, saw] = [applyPatch(turn.before, patch), applyPatch(seen(turn), patch)]
    // A fork whose chosen the revert wrote, or that it brought back, and that it leaves decided.
    const put = new Set(patch.flatMap(({ path: at }) => /^([a-z]+\d+)\.(chosen|\$item)$/.exec(at)?.[1] ?? []))
    return forksIn(landed).flatMap(([f, item]): [Id, Subject, Subject][] =>
      put.has(f) && item.chosen !== null ? [[f, landed, saw]] : [],
    )
  }
  return ops.flatMap((op, k): [Id, Subject, Subject][] => {
    if (op.type !== 'decide') return []
    const landed = applyOps(turn.before, ops.slice(0, k))
    const saw = applyOps(seen(turn), ops.slice(0, k))
    return 'subject' in landed && 'subject' in saw ? [[op.fork, landed.subject, saw.subject]] : []
  })
}

// Sessions of agents rewording boxes and the user re-pointing a branch and deciding on it in one request.
const aRewordAndDecideSession = fc.array(
  fc.oneof(
    fc.record({
      actor: fc.constantFrom<Actor>('agent:a', 'agent:b'),
      ops: fc.tuple(anId, aText).map(([x, value]): Op[] => [{ type: 'set', path: path(`${x}.text`), value }]),
      lag: fc.nat({ max: 3 }),
    }),
    fc.record({ actor: fc.constant<Actor>('user'), ops: aConnectThenDecide, lag: fc.nat({ max: 3 }) }),
  ),
  { minLength: 2, maxLength: 12 },
)

const landsOnWhatTheUserSaw = (turn: Turn) => {
  for (const [f, landed, saw] of decisions(turn)) {
    expect(view(landed, context(landed, f))).toEqual(view(saw, context(saw, f)))
  }
}

test('DecisionsLandOnWhatTheUserSaw: a decision lands only if its fork and everything under it are what the user saw', () => {
  always(landsOnWhatTheUserSaw)
  always(landsOnWhatTheUserSaw, aRewordAndDecideSession)
  always(landsOnWhatTheUserSaw, anUndoSession)
})

const landsWithTheDangersTheUserSaw = (turn: Turn) => {
  for (const [f, landed, saw] of decisions(turn)) {
    expect(view(landed, attachedTo(landed, context(landed, f)))).toEqual(view(saw, attachedTo(saw, context(saw, f))))
  }
}

test('DecisionsLandOnTheDangersTheUserSaw: a decision lands only with the notes and dangers the user saw', () => {
  always(landsWithTheDangersTheUserSaw)
  always(landsWithTheDangersTheUserSaw, anUndoSession)
})

const frozenForAgents = ({ actor, before, answer }: Turn) => {
  if (actor === 'user' || !answer.ok) return
  const touched = answer.patch.flatMap((change) => {
    if (/\.(at|size)$/.test(change.path)) return []
    const hit = [change.path.split('.')[0] ?? '']
    if (change.path.endsWith('.on') && typeof change.to === 'string') hit.push(change.to)
    return hit
  })
  for (const [f, item] of forksIn(before)) {
    if (item.chosen === null) continue
    const frozen = new Set<string>([...context(before, f), ...attachedTo(before, context(before, f))])
    expect(touched.filter((x) => frozen.has(x))).toEqual([])
  }
}

test('DecidedContextFrozenForAgents: no agent entry changes a decided context or what is attached to it', () => {
  always(frozenForAgents)
  always(frozenForAgents, anUndoSession)
})

test('OwnEntriesNeverConflict: a request gets no conflict when every entry since its base is its own', () => {
  always((turn) => {
    const { actor, log, answer, ops, base } = turn
    // An undo checks what it takes back since the entry it reverts, and the decision it puts back since its base.
    const since = isRevert(ops) ? Math.min(ops[0].v, base) : base
    if (log.slice(since).every((entry) => entry.actor === actor)) {
      expect(answer.ok || answer.error).not.toBe('conflict')
    }
  })
})

test('EditsKeepTheirQuestion: an edit lands only under the questions its actor saw, a move aside', () => {
  always((turn) => {
    const [op] = turn.ops
    if (!turn.after || turn.ops.length !== 1 || !op) return
    const moves = op.type === 'set' && /\.(at|size)$/.test(op.path)
    const x =
      op.type === 'delete'
        ? op.id
        : op.type === 'connect'
          ? op.fork
          : op.type === 'set' && !moves
            ? op.path.split('.')[0]
            : null
    if (!x) return
    for (const [f, item] of forksIn(turn.before)) {
      if (item.branches.some(({ to }) => to === x)) expect(unplaced(item)).toEqual(unplaced(seen(turn).items[f]))
    }
  })
})

// formal/UndoRedo.tla, "Properties", on every accepted undo or redo: `target` is the entry it reverts.
type Reverted = Turn & { target: Entry; patch: Entry['patch']; kept: string[] }
function reverts(rule: (turn: Reverted) => void) {
  const each = (turn: Turn) => {
    const { ops, log, answer } = turn
    const target = isRevert(ops) ? log[ops[0].v - 1] : undefined
    if (target && answer.ok) rule({ ...turn, target, patch: answer.patch, kept: answer.kept })
  }
  always(each)
  always(each, anUndoSession)
}
// `title` and each `framing.*` field stand for themselves; any other path for its item.
const itemOf = (at: string) => (/^(title|framing\.)/.test(at) ? at : (at.split('.')[0] ?? ''))
const isPosition = (at: string) => /\.(at|size)$/.test(at)
// `<id>.$item` covers every field path of the item.
const overlaps = (a: string, b: string) =>
  a === b || [a, b].some((w) => w.endsWith('.$item') && itemOf(w) === itemOf(a === w ? b : a))
const others = ({ log, target, actor }: Reverted) => log.slice(target.v).filter((entry) => entry.actor !== actor)

test('UndoKeepsOthersPaths: an undo or a redo never changes a path another actor wrote last', () => {
  reverts((turn) => {
    for (const { path: at } of turn.patch) {
      expect(turn.log.findLast((entry) => entry.patch.some((c) => overlaps(c.path, at)))?.actor).toBe(turn.actor)
    }
  })
})

test('UndoLandsOnlyOnUntouchedItems: no other actor changed an item the reverted patch did more than move, positions aside', () => {
  reverts((turn) => {
    const items = new Set(turn.target.patch.filter((c) => !isPosition(c.path)).map((c) => itemOf(c.path)))
    const touched = others(turn).flatMap((entry) => entry.patch.filter((c) => !isPosition(c.path)))
    expect(touched.filter((c) => items.has(itemOf(c.path)))).toEqual([])
  })
})

test('RedoReappliesOnlyReverted: a redo puts back only what its undo reverted, to the value the undo took away', () => {
  reverts(({ ops, target, patch }) => {
    if (ops[0]?.type !== 'redo') return
    for (const c of patch) expect(target.patch.some((u) => u.path === c.path && same(u.from, c.to))).toBe(true)
  })
})

test('RefusalsWriteNothing: every undo or redo entry changes something and leaves the subject valid', () => {
  reverts(({ before, patch }) => {
    expect(patch).not.toEqual([])
    expect(broken(applyPatch(before, patch))).toBeNull()
  })
})

const sorted = (paths: string[]) => paths.toSorted()

test('KeptListsWhatWasLeft: each change of the reverted patch is either written back or kept', () => {
  reverts(({ target, patch, kept }) => {
    expect(sorted([...patch.map((c) => c.path), ...kept])).toEqual(sorted(target.patch.map((c) => c.path)))
  })
})

// The stacks the rules give, read from each entry's history: an entry is on the undo stack unless its latest undo
// was not redone; an undo entry is on the redo stack while it is the last word on its entry and its actor wrote no
// new entry since.
// The entry an entry acts on: itself, the entry an undo reverts, or the entry a redo's undo reverted.
function about(log: readonly Entry[], entry: Entry): number {
  if (!isRevert(entry.ops)) return entry.v
  const [{ type, v }] = entry.ops
  if (type === 'undo') return v
  const undone = log[v - 1]?.ops[0]
  return undone?.type === 'undo' ? undone.v : 0
}

function expected(log: readonly Entry[], actor: Actor) {
  const own = log.filter((entry) => entry.actor === actor && !closes(entry))
  const chain = (w: number) => own.filter((entry) => about(log, entry) === w)
  const fresh = own.filter((entry) => !isRevert(entry.ops))
  return {
    undo: fresh.filter((entry) => chain(entry.v).at(-1)?.ops[0]?.type !== 'undo').map((entry) => entry.v),
    redo: own
      .filter((entry) => entry.ops[0]?.type === 'undo' && chain(about(log, entry)).at(-1) === entry)
      .filter((entry) => !fresh.some((later) => later.v > entry.v))
      .map((entry) => entry.v),
  }
}

test('StacksFollowTheRules and StuckNeverBlocks: the stacks match each entry’s history, and any entry on them may be reverted', () => {
  fc.assert(
    fc.property(aSession, (steps) => {
      const { log, subject } = play(steps)
      for (const actor of ['user', 'agent:a', 'agent:b'] as const) {
        const { undo, redo } = stacks(log, actor)
        expect({ undo: undo.toSorted((a, b) => a - b), redo: redo.toSorted((a, b) => a - b) }).toEqual(
          expected(log, actor),
        )
        for (const [type, stack] of [
          ['undo', undo],
          ['redo', redo],
        ] as const) {
          for (const v of stack) {
            const answer = evaluate(subject, log, actor, { base: subject.version, ops: [{ type, v }] })
            expect(answer.ok || answer.error).not.toBe('not-on-stack')
          }
        }
      }
    }),
    { numRuns: 100 },
  )
})

test('projection: deciding a branch rejects exactly its projection, never the fork itself nor what is already rejected', () => {
  fc.assert(
    fc.property(aSession, (steps) => {
      const { subject } = play(steps)
      const before = rejected(subject)
      for (const [f] of forksIn(subject)) {
        for (const branch of [0, 1] as const) {
          const projected = projection(subject, f, branch)
          expect(projected.has(f) || [...projected].some((x) => before.has(x))).toBe(false)
          const decided = applyOps(subject, [{ type: 'decide', fork: f, branch }])
          if ('subject' in decided) {
            const fallen = [...rejected(decided.subject)].filter((x) => !before.has(x))
            expect(fallen.toSorted()).toEqual([...projected].toSorted())
          }
        }
      }
    }),
  )
})

const projectedOutcomes = (subject: Subject, f: Id, branch: BranchIndex) =>
  [...projection(subject, f, branch)].filter((x) => subject.items[x]?.kind === 'outcome').length

test('ranking: each fork rejects the outcomes of its smaller projection', () => {
  always(({ after }) => {
    if (after === null) return
    for (const { fork: f, rejects } of ranking(after)) {
      expect(rejects).toBe(Math.min(projectedOutcomes(after, f, 0), projectedOutcomes(after, f, 1)))
    }
  })
})

// How far back a fork or a twin reaches: mostly the last boxes, so that shapes repeat.
const aBack = fc.nat({ max: 3 })
const aBox = fc.oneof(
  fc.record({ kind: fc.constant('outcome'), text: fc.constantFrom('Manual filing', ' manual  FILING', 'API filing') }),
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('fork'),
      yes: fc.option(aBack, { nil: null, freq: 8 }),
      no: fc.option(aBack, { nil: null, freq: 8 }),
      decidedBy: fc.constantFrom<Fork['decidedBy']>('user', 'user', 'world'),
      chosen: fc.option(aBranch, { nil: null, freq: 2 }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant('twin'), of: aBack, chosen: fc.option(aBranch, { nil: null, freq: 2 }) }),
  },
)
// Acyclic subjects built to repeat themselves, so that forks change nothing often: each box is an outcome from a
// small pool of texts, a fork over earlier boxes, decided or not, or a twin: a copy of an earlier box, decided its own
// way, and an open fork over the box and its copy. Dangers from a small pool land on any box.
const aRepeatingSubject = fc
  .record({
    boxes: fc.array(aBox, { minLength: 1, maxLength: 12 }),
    dangers: fc.array(
      fc.record({ on: fc.nat(), text: fc.constantFrom('Cannot be recalled', 'CANNOT be recalled ', 'Costly') }),
      { maxLength: 4 },
    ),
  })
  .map(({ boxes, dangers }): Subject => {
    const built: Item[] = []
    const back = (n: number) => built.length - 1 - (n % built.length)
    const earlier = (n: number | null) => (n === null || built.length === 0 ? null : `b${back(n)}`)
    for (const box of boxes) {
      if (box.kind === 'outcome') built.push(outcome(box.text))
      else if (box.kind === 'fork') {
        const chosen = box.decidedBy === 'user' ? box.chosen : null
        built.push(fork('Leave alone?', earlier(box.yes), earlier(box.no), { decidedBy: box.decidedBy, chosen }))
      } else if (built.length > 0) {
        const of = back(box.of)
        const item = built[of] ?? outcome('Manual filing')
        built.push(item.kind === 'fork' && item.decidedBy === 'user' ? { ...item, chosen: box.chosen } : item)
        built.push(fork('Leave alone?', `b${of}`, `b${built.length - 1}`))
      }
    }
    const items: Record<Id, Item> = {}
    built.forEach((item, i) => (items[id(`b${i}`)] = item))
    dangers.forEach((one, k) => (items[id(`d${k}`)] = danger(`b${one.on % Math.max(built.length, 1)}`, one.text)))
    return Object.assign(empty(), { items })
  })

const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ')
const choose = (subject: Subject, f: Id, chosen: BranchIndex): Subject => {
  const item = subject.items[f]
  return item?.kind === 'fork' ? { ...subject, items: { ...subject.items, [f]: { ...item, chosen } } } : subject
}
/** What is in play: the texts of the live outcomes and of the dangers not rejected. */
const inPlay = (subject: Subject) => {
  const now = live(subject)
  const off = rejected(subject)
  const texts = (kind: Item['kind'], keep: (x: Id) => boolean) =>
    [
      ...new Set(itemsOf(subject).flatMap(([x, item]) => (item.kind === kind && keep(x) ? [norm(item.text)] : []))),
    ].toSorted()
  return { outcomes: texts('outcome', (x) => now.has(x)), dangers: texts('danger', (x) => !off.has(x)) }
}

test('changes nothing: deciding a flagged open fork either way leaves the same outcomes and dangers in play', () => {
  fc.assert(
    fc.property(aRepeatingSubject, (subject) => {
      const before = inPlay(subject)
      for (const f of changesNothing(subject)) {
        const item = subject.items[f]
        if (item?.kind !== 'fork' || item.decidedBy === 'world' || item.chosen !== null) continue
        for (const branch of [0, 1] as const) expect(inPlay(choose(subject, f, branch))).toEqual(before)
      }
    }),
    { numRuns: 2000 },
  )
})
