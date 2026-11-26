// Properties named after the invariants of docs/format.md and of the TLA+ models in formal/, checked on random
// sessions of the real operations. Each oracle is written from the format's sentence, not from the engine.
import { expect, test } from 'bun:test'
import * as fc from 'fast-check'
import { evaluate } from './evaluate.ts'
import type { Actor, BranchIndex, Fork, Id, Op, Subject } from './model.ts'
import { applyPatch, replay } from './patch.ts'
import { create, danger, fork, id, note, outcome, path, session } from './testing.ts'

const forks = ['f1', 'f2', 'f3'].map(id)
const ids = [...forks, ...['o1', 'o2', 'n1', 'd1'].map(id)]
const anId = fc.constantFrom(...ids)
const aTarget = fc.option(anId, { nil: null, freq: 2 })
const aBranch = fc.constantFrom<BranchIndex>(0, 1)
const aText = fc.constantFrom('', 'Six months on, it failed.', 'Yes')

const aFork = fc
  .record({
    yes: aTarget,
    no: aTarget,
    decidedBy: fc.constantFrom<Fork['decidedBy']>('user', 'user', 'world'),
    irreversible: fc.boolean(),
    premortem: fc.option(aText, { nil: null }),
    recommended: fc.option(aBranch, { nil: null }),
  })
  .map(({ yes, no, ...fields }) => fork('Leave alone?', yes, no, fields))

// Each id keeps one kind, mostly, so that random sessions build subjects that grow.
const aCreate: fc.Arbitrary<Op> = fc.oneof(
  { weight: 4, arbitrary: fc.tuple(fc.constantFrom(...forks), aFork).map(([raw, item]) => create(raw, item)) },
  { weight: 2, arbitrary: fc.constantFrom('o1', 'o2').map((raw) => create(raw, outcome('Manual filing'))) },
  { weight: 1, arbitrary: anId.map((on) => create('n1', note(on, '3 schools out of 4'))) },
  { weight: 1, arbitrary: anId.map((on) => create('d1', danger(on, 'Cannot be recalled'))) },
  { weight: 1, arbitrary: fc.tuple(anId, aFork).map(([raw, item]) => create(raw, item)) },
)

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
  fc
    .oneof(
      fc
        .tuple(fc.constantFrom(...forks), fc.constantFrom('user', 'world'))
        .map(([f, value]) => [`${f}.decidedBy`, value] as const),
      fc.tuple(fc.constantFrom(...forks), fc.boolean()).map(([f, value]) => [`${f}.irreversible`, value] as const),
      fc
        .tuple(fc.constantFrom(...forks), fc.option(aText, { nil: null }))
        .map(([f, value]) => [`${f}.premortem`, value] as const),
      fc
        .tuple(fc.constantFrom(...forks), fc.option(aBranch, { nil: null }))
        .map(([f, value]) => [`${f}.recommended`, value] as const),
      fc.tuple(fc.constantFrom('n1', 'd1'), aTarget).map(([x, value]) => [`${x}.on`, value] as const),
      fc.tuple(anId, aText).map(([x, value]) => [`${x}.text`, value] as const),
    )
    .map(([raw, value]): Op => ({ type: 'set', path: path(raw), value })),
  fc.constant<Op>({ type: 'done' }),
)

type Step = { actor: Actor; ops: Op[]; lag: number }
const aStep: fc.Arbitrary<Step> = fc.record({
  actor: fc.constantFrom<Actor>('user', 'agent:a', 'agent:b'),
  ops: fc.oneof({ weight: 4, arbitrary: anOp.map((op) => [op]) }, fc.array(anOp, { minLength: 2, maxLength: 3 })),
  lag: fc.nat({ max: 3 }),
})
const aSession = fc.array(aStep, { minLength: 5, maxLength: 40 })

// Every session starts from a subject of every kind: f1 to f2 or o2, f2 to f3 or o1, f3 (irreversible) to o1 or o2.
const START: Op[] = [
  create('o1', outcome('Manual filing')),
  create('o2', outcome('API filing')),
  create('f3', fork('Is the API stable?', 'o1', 'o2', { irreversible: true })),
  create('f2', fork('Does every funder have an API?', 'f3', 'o1')),
  create('f1', fork('Does the filing leave without a manual step?', 'f2', 'o2')),
  create('n1', note('f1', '3 schools out of 4 ask for it')),
  create('d1', danger('f2', 'A filing cannot be recalled')),
]

/** Plays the steps; each request's base lags behind the current version, never before its actor's last base. */
function play(steps: Step[], each: (before: Subject, after: Subject | null) => void = () => {}) {
  const s = session(START)
  const last = new Map<Actor, number>()
  for (const { actor, ops, lag } of steps) {
    const before = s.subject
    const base = Math.max(last.get(actor) ?? 0, before.version - lag)
    const answer = s.send(actor, ops, base)
    if (answer.ok) last.set(actor, base)
    each(before, answer.ok ? s.subject : null)
  }
  return s
}

const forksIn = (subject: Subject) =>
  Object.entries(subject.items).filter((entry): entry is [Id, Fork] => entry[1].kind === 'fork')

/** Holds `rule` on the subject after every accepted request of every random session. */
function holds(rule: (subject: Subject) => boolean) {
  fc.assert(
    fc.property(aSession, (steps) => {
      play(steps, (_, after) => expect(after === null || rule(after)).toBe(true))
    }),
  )
}

test('two-branches: every fork has exactly two branches', () => {
  holds((subject) => forksIn(subject).every(([, f]) => f.branches.length === 2))
})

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
    forksIn(subject).every(([, f]) => !f.irreversible || f.chosen === null || (f.premortem ?? '') !== ''),
  )
})

const content = ({ title, framing, items }: Subject) => ({ title, framing, items })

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
    fc.property(aSession, aStep, (steps, { actor, ops }) => {
      const subject = play(steps).subject
      const copy = structuredClone(subject)
      evaluate(subject, actor, { base: subject.version, ops })
      expect(subject).toEqual(copy)
    }),
  )
})
