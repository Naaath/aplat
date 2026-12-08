import { expect, test } from 'bun:test'
import { empty, parseId, type Fork, type Id, type Item, type Subject } from '@aplat/engine'
import { layout, toNodes } from './boxes.ts'
import { say } from './words.ts'

const id = (raw: string): Id => {
  const parsed = parseId(raw)
  if (!parsed) throw new Error(`${raw} is not an item id`)
  return parsed
}

const fork = (yes: string | null, no: string | null, at: Fork['at']): Fork => ({
  kind: 'fork',
  text: 'A question?',
  decidedBy: 'user',
  irreversible: false,
  premortem: null,
  opposite: null,
  tripwire: null,
  probe: null,
  recommended: null,
  chosen: null,
  branches: [
    { label: 'Yes', to: yes === null ? null : id(yes) },
    { label: 'No', to: no === null ? null : id(no) },
  ],
  at,
})
const outcome: Item = { kind: 'outcome', text: 'An outcome', at: null }
const subject = (items: Record<string, Item>): Subject => ({ ...empty(), items })
/** Text measured as 8 px a character. */
const lines = (text: string, _font: string, width: number) => Math.max(1, Math.ceil((text.length * 8) / width))

test('an id deleted then created again is drawn next to its new fork, not where the deleted box was', () => {
  const f2 = fork(null, null, { x: 0, y: 600 })
  const first = layout(
    subject({ f1: fork('o1', 'o2', { x: 0, y: 0 }), o1: outcome, o2: outcome, f2 }),
    new Map(),
    lines,
  )
  expect(first.at.get(id('o2'))).toEqual({ x: 400, y: 88 })

  const deleted = layout(subject({ f1: fork('o1', null, { x: 0, y: 0 }), o1: outcome, f2 }), first.drawn, lines)
  const again = layout(
    subject({ f1: fork('o1', null, { x: 0, y: 0 }), o1: outcome, f2: fork('o2', null, { x: 0, y: 600 }), o2: outcome }),
    deleted.drawn,
    lines,
  )
  expect(again.at.get(id('o2'))).toEqual({ x: 400, y: 600 })
})

test('a warning names its branch by position when both branches carry the same label', () => {
  const same = fork('o1', 'o2', null)
  same.branches[1].label = ' Yes '
  expect(say({ item: id('f1'), warning: 'recommended-without-danger', branch: 0 }, same)).toBe(
    'Branch 1 leads to a box with no danger',
  )
  expect(say({ item: id('f1'), warning: 'recommended-without-danger', branch: 1 }, same)).toBe(
    'Branch 2 leads to a box with no danger',
  )
})

test('the boxes come in the order Tab walks them: the ranked forks in ranked order, then the rest in items order', () => {
  const s = subject({
    o1: outcome,
    f1: fork('o1', 'f2', null),
    f2: fork('o1', 'f3', null),
    o2: outcome,
    f3: fork('o2', 'o1', null),
  })
  const ranking = [
    { fork: id('f3'), irreversible: true, rejects: 0 },
    { fork: id('f1'), irreversible: false, rejects: 1 },
  ]
  const drawn = {
    rejected: new Set<Id>(),
    fresh: new Set<Id>(),
    createdBy: new Map(),
    warnings: new Map(),
    at: new Map(),
    ranking,
    changesNothing: new Set<Id>(),
    wide: false,
  }
  expect(toNodes(s, drawn, [], lines).map((node) => node.id)).toEqual(['f3', 'f1', 'o1', 'f2', 'o2'])
})
