import { attached, forksOf, itemsOf, targets } from './graph.ts'
import type { BranchIndex, Id, Subject } from './model.ts'

/** A structural flaw that breaks no invariant, answered with every accepted request (lint on edit). */
export type Warning = {
  warning:
    | 'same-target'
    | 'empty-port'
    | 'empty-label'
    | 'duplicate-labels'
    | 'unreachable-outcome'
    | 'recommended-without-note'
    | 'recommended-without-danger'
    | 'irreversible-without-danger'
  item: Id
  branch: BranchIndex | null
}

/** The warnings of a subject: per fork in the order of `items`, then the outcomes no branch leads to. */
export function warnings(subject: Subject): Warning[] {
  const kindsOn = (id: Id) => attached(subject, new Set([id])).map((on) => subject.items[on]?.kind)
  const forks = forksOf(subject).flatMap(([item, fork]): Warning[] => {
    const [yes, no] = fork.branches
    const found: Warning[] = []
    const flag = (warning: Warning['warning'], branch: BranchIndex | null = null) =>
      found.push({ warning, item, branch })
    if (yes.to !== null && yes.to === no.to) flag('same-target')
    fork.branches.forEach(({ to }, b) => to === null && flag('empty-port', b === 0 ? 0 : 1))
    fork.branches.forEach(({ label }, b) => label.trim() === '' && flag('empty-label', b === 0 ? 0 : 1))
    if (yes.label.trim() !== '' && yes.label.trim() === no.label.trim()) flag('duplicate-labels')
    if (fork.recommended !== null && !kindsOn(item).includes('note')) flag('recommended-without-note', fork.recommended)
    if (fork.recommended !== null)
      fork.branches.forEach(
        ({ to }, b) =>
          to !== null && !kindsOn(to).includes('danger') && flag('recommended-without-danger', b === 0 ? 0 : 1),
      )
    if (fork.irreversible && !kindsOn(item).includes('danger')) flag('irreversible-without-danger')
    return found
  })
  const led = new Set(itemsOf(subject).flatMap(([, item]) => targets(item)))
  const outcomes = itemsOf(subject).flatMap(([item, { kind }]): Warning[] =>
    kind === 'outcome' && !led.has(item) ? [{ warning: 'unreachable-outcome', item, branch: null }] : [],
  )
  return [...forks, ...outcomes]
}
