import { expect, test } from 'bun:test'
import { empty, parseId, type Fork, type Id, type Item, type Subject } from '@aplat/engine'
import { layout, say } from './boxes.ts'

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

test('an id deleted then created again is drawn next to its new fork, not where the deleted box was', () => {
  const f2 = fork(null, null, { x: 0, y: 600 })
  const first = layout(subject({ f1: fork('o1', 'o2', { x: 0, y: 0 }), o1: outcome, o2: outcome, f2 }), new Map())
  expect(first.at.get(id('o2'))).toEqual({ x: 290, y: 76 })

  const deleted = layout(subject({ f1: fork('o1', null, { x: 0, y: 0 }), o1: outcome, f2 }), first.drawn)
  const again = layout(
    subject({ f1: fork('o1', null, { x: 0, y: 0 }), o1: outcome, f2: fork('o2', null, { x: 0, y: 600 }), o2: outcome }),
    deleted.drawn,
  )
  expect(again.at.get(id('o2'))).toEqual({ x: 290, y: 600 })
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
