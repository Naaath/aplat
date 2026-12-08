// Every word the canvas writes or reads out, in one place, in the glossary's words: changing the page's language is
// this file. Pure.
import type { Actor, Item, Ranked, Warning } from '@aplat/engine'
import { plural, why } from '../commands/words.ts'

/** How each branch state is read out: what the user picked, what that rejected, what the agent recommends. */
export const ADVICE = {
  chosen: 'decided',
  rejected: 'rejected by the decision',
  recommended: 'recommended by the agent',
  open: '',
  world: 'the world decides: both branches stay in play',
} as const

const KIND: Record<Item['kind'], string> = {
  fork: 'Fork',
  outcome: 'Outcome',
  note: 'Note',
  danger: 'Danger',
  frame: 'Frame',
}

/** Each warning in plain words; `branch` names the branch it flags, if any. */
const SAY: Record<Warning['warning'], (branch: string) => string> = {
  'same-target': () => 'Both branches lead to the same box: deciding changes nothing',
  'empty-port': (branch) => `${branch} leads nowhere yet`,
  'empty-label': (branch) => `No label on ${branch}`,
  'duplicate-labels': () => 'Both branches carry the same label',
  'unreachable-outcome': () => 'No branch leads here',
  'recommended-without-note': (branch) => `The agent recommends ${branch} with no note to back it`,
  'recommended-without-danger': (branch) => `${branch} leads to a box with no danger`,
  'irreversible-without-danger': () => 'Irreversible, with no danger attached',
}

/** A warning in plain words, naming its branch by its label, or by its place when the label is empty or both share it. */
export function say({ warning, branch }: Warning, item: Item): string {
  const labels = item.kind === 'fork' ? item.branches.map((one) => one.label.trim()) : []
  const label = branch === null ? '' : (labels[branch] ?? '')
  return SAY[warning](label && labels[0] !== labels[1] ? `“${label}”` : `Branch ${branch === 1 ? 2 : 1}`)
}

/** Who created an item, as its box says it: one name for every agent. */
const who = (actor: Actor) => (actor === 'user' ? 'you' : 'the agent')

export const counted = (warnings: readonly Warning[]) => plural(warnings.length, 'warning')

/** A box's kind, in words. */
export const kindOf = (item: Item) =>
  item.kind === 'fork' && item.decidedBy === 'world' ? 'World fork' : KIND[item.kind]

/** A box as the page names it: its kind, then its text. */
export const boxName = (item: Item) => `${kindOf(item)}: ${item.text}`

const SIDE = { left: 'to the left', right: 'to the right', top: 'above', bottom: 'below' } as const

const SAME = 'Both branches lead to the same thing'

export const WORDS = {
  edit: (text: string) => (text ? `Text of “${text}”` : 'Text of the new box'),
  offscreen: {
    arrow: { left: '←', right: '→', top: '↑', bottom: '↓' },
    count: (n: number) => (n === 1 ? '1 box' : `${n} boxes`),
    fresh: (n: number) => `, ${n} new`,
    label: (side: keyof typeof SIDE, count: number, fresh: number) =>
      `${count === 1 ? '1 box' : `${count} boxes`} ${SIDE[side]}${fresh > 0 ? `, ${fresh} new` : ''}: show the nearest`,
  },
  destination: {
    kind: 'Destination',
    named: (text: string) => `Destination: ${text}`,
    title: 'What the subject aims at: every path is measured against it. Click to change it.',
  },
  counts: (notes: number, dangers: number) =>
    [notes && plural(notes, 'note'), dangers && plural(dangers, 'danger')].filter(Boolean).join(', '),
  canvas: 'Canvas',
  laying: 'The agent is laying out this subject.',
  box: {
    by: (actor: Actor) => `by ${who(actor)}`,
    decided: (label: string) => `decided: ${label}`,
    irreversible: 'irreversible',
    rank: (rank: number) => `rank ${rank}`,
    next: (ranked: Ranked) => `next: ${why(ranked)}`,
    changesNothing: `changes nothing: ${SAME.toLowerCase()}`,
    rejected: 'rejected',
    fresh: 'new since your last Done',
  },
  fork: {
    new: 'New',
    irreversible: 'Irreversible',
    reopen: 'Reopen',
    reopenFork: (fork: string) => `Reopen “${fork}”`,
    next: 'Next',
    nextLead: 'Next: ',
    nextWhy: (ranked: Ranked) => `Next: ${why(ranked)}`,
    changesNothing: 'Changes nothing',
    same: SAME,
  },
  branch: {
    empty: (label: string) => `${label} · + outcome`,
    fill: (label: string, fork: string) => `“${label}” on “${fork}” leads nowhere: add its outcome`,
    chosen: (label: string) => `✓ ${label}`,
    world: (label: string) => `“${label}”: ${ADVICE.world}`,
    decided: (label: string, fork: string) => `“${label}”, decided, on “${fork}”`,
    decide: (label: string, fork: string, advice: string) =>
      `Decide “${label}” on “${fork}”${advice ? `, ${advice}` : ''}`,
  },
  note: { kind: 'Note', swap: 'Make it a danger', swapOne: (text: string) => `Make “${text}” a danger` },
  danger: { kind: 'Danger', swap: 'Make it a note', swapOne: (text: string) => `Make “${text}” a note` },
  confirm: {
    irreversible: 'Irreversible.',
    decide: (label: string, fork: string) => ` Decide “${label}” on “${fork}”`,
    premortem: 'Pre-mortem:',
    opposite: 'Consider the opposite:',
    tripwire: 'Revisit if:',
    noPremortem: 'This fork has no pre-mortem yet. Ask the agent to write one, then decide.',
    confirm: (label: string) => `Decide “${label}”`,
    cancel: 'Cancel',
  },
  again: (label: string) => `“${label}” is already decided · click to reopen`,
  projection: (label: string, forks: number, outcomes: number, left: number) => {
    const fallen = [forks && plural(forks, 'fork'), outcomes && plural(outcomes, 'outcome')].filter(Boolean)
    const fall =
      fallen.length === 0 ? 'nothing falls' : `${fallen.join(' and ')} ${forks + outcomes === 1 ? 'falls' : 'fall'}`
    return `If “${label}”: ${fall}, ${plural(left, 'outcome')} left`
  },
  verdict: {
    title: 'Everything is decided',
    outcome: 'Outcome: ',
    possible: (outcomes: number, world: readonly string[]) =>
      `${plural(outcomes, 'outcome')} still possible${world.length > 0 ? `, as the world decides ${world.map((text) => `“${text}”`).join(', ')}` : ''}:`,
    irreversible: 'Irreversible:',
    premortem: (premortem: string) => `Pre-mortem: ${premortem}`,
    noPremortem: 'No pre-mortem',
    dangers: (dangers: number) => `${plural(dangers, 'danger')} still in play:`,
    on: (box: string) => `, on “${box}”`,
    waits: 'What waits:',
    later: (text: string, revisitWhen: string) => `${text}: revisit when ${revisitWhen}`,
    close: 'Close',
    closeVerdict: 'Close the verdict',
    copy: 'Copy the verdict',
    reopenLast: 'Reopen the last',
    copied: 'The verdict is copied.',
    selected: 'The browser refused to copy: the verdict is selected, copy it with Ctrl-C.',
  },
}
