// The user's decisions as the canvas takes them: a branch hovered or focused shows what deciding it would reject,
// an irreversible fork asks a second gesture that quotes its pre-mortem, and each decision is announced with what it
// rejected.
import {
  parseId,
  stacks,
  verdict,
  type BranchIndex,
  type Entry,
  type Id,
  type Ops,
  type Revert,
  type Subject,
} from '@aplat/engine'
import { create } from 'zustand'
import { caughtUp, revert, send, syncState } from '../sync/page.ts'
import { field } from '../sync/store.ts'

type Gestures = {
  /** The irreversible decision waiting for its second gesture. */
  confirming: { fork: Id; branch: BranchIndex } | null
  /** The last announcement, read out by the canvas's live region. */
  said: string
  /** The branch label under the pointer, and the one with the focus: the canvas shows the first one's projection. */
  pointer: Projecting | null
  focus: Projecting | null
}

type Projecting = { fork: Id; branch: BranchIndex }

export const useGestures = create<Gestures>(() => ({ confirming: null, said: '', pointer: null, focus: null }))

/** The branch whose projection shows: the one under the pointer, else the one with the focus. */
export const projected = ({ pointer, focus }: Gestures) => pointer ?? focus

export const project = (by: 'pointer' | 'focus', fork: Id, branch: BranchIndex) =>
  useGestures.setState({ [by]: { fork, branch } })

export const unproject = (by: 'pointer' | 'focus') => useGestures.setState({ [by]: null })

const outcomes = (subject: Subject, ids: Iterable<Id>) =>
  [...ids].filter((id) => subject.items[id]?.kind === 'outcome').length

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The verdict as it is said when it appears: the one outcome, or how many are still possible. */
function decidedLine(subject: Subject): string {
  const found = verdict(subject)
  if (!found) return ''
  const [only, ...others] = found.outcomes
  const text = only && others.length === 0 ? subject.items[only]?.text : undefined
  return `Everything is decided: ${text ?? `${plural(found.outcomes.length, 'outcome')} still possible`}.`
}

/** Decides a fork; on an irreversible one, the first call asks and the second, with `confirmed`, decides. */
export function decide(id: Id, branch: BranchIndex, confirmed = false): void {
  const { display, live: before, link } = syncState()
  const fork = display.items[id]
  if (link === 'stopped' || fork?.kind !== 'fork' || fork.decidedBy === 'world' || fork.chosen === branch) return
  if (fork.irreversible && !confirmed) {
    useGestures.setState({ confirming: { fork: id, branch } })
    return
  }
  useGestures.setState({ confirming: null })
  const saved = send([{ type: 'decide', fork: id, branch }])
  const { live: after, display: decided } = syncState()
  // The decision that leaves nothing open says so, since the verdict panel takes no focus.
  const verdictLine = verdict(display) ? '' : decidedLine(decided)
  const fell = outcomes(
    display,
    [...before].filter((one) => !after.has(one)),
  )
  // Said once the owner holds it: a refused decision is never announced as made.
  void saved.then((accepted) =>
    useGestures.setState({
      said: accepted
        ? `Decided “${fork.text}”: ${fork.branches[branch].label}. ${plural(fell, 'outcome')} rejected.${verdictLine ? ` ${verdictLine}` : ''}`
        : `Not decided: “${fork.text}” stays as it was.`,
    }),
  )
}

export function reopen(id: Id): void {
  const { display, live: before, link } = syncState()
  const fork = display.items[id]
  if (link === 'stopped' || fork?.kind !== 'fork' || fork.chosen === null) return
  const saved = send([{ type: 'reopen', fork: id }])
  const after = syncState()
  const back = outcomes(
    after.display,
    [...after.live].filter((one) => !before.has(one)),
  )
  void saved.then((accepted) =>
    useGestures.setState({
      said: accepted
        ? `Reopened “${fork.text}”. ${plural(back, 'outcome')} back in play.`
        : `Not reopened: “${fork.text}” stays decided.`,
    }),
  )
}

/** Turns a note into a danger or a danger into a note, keeping its text, attachment and place. */
export function swapKind(id: Id): void {
  const { display, link } = syncState()
  const item = display.items[id]
  if (link === 'stopped' || (item?.kind !== 'note' && item?.kind !== 'danger')) return
  const kind = item.kind === 'note' ? 'danger' : 'note'
  const saved = send([{ type: 'set', path: `${id}.kind`, value: kind }])
  void saved.then((accepted) =>
    useGestures.setState({
      said: accepted ? `“${item.text}” is now a ${kind}.` : `Not changed: “${item.text}” stays a ${item.kind}.`,
    }),
  )
}

export const nameOf = (subject: Subject, raw: string, otherwise: string) => {
  const id = parseId(raw)
  const text = id ? subject.items[id]?.text : undefined
  return text ? `“${text}”` : raw || otherwise
}

/** A gesture as the user made it, for what the owner never confirmed and for what an undo takes back. */
export function gesture(ops: Ops, subject: Subject): string {
  const [op] = ops
  if (op?.type === 'undo' || op?.type === 'redo') return op.type === 'undo' ? 'Undo' : 'Redo'
  const name = (id: Id) => nameOf(subject, id, id)
  if (op?.type === 'decide') {
    const fork = subject.items[op.fork]
    const label = fork?.kind === 'fork' ? `“${fork.branches[op.branch].label}”` : `branch ${op.branch + 1}`
    return `Decide ${label} on ${name(op.fork)}`
  }
  if (op?.type === 'reopen') return `Reopen ${name(op.fork)}`
  if (op?.type === 'done') return 'Done: send this round to the agent'
  if (op?.type === 'set' && op.path.endsWith('.kind'))
    return `Make ${nameOf(subject, op.path.split('.')[0] ?? '', 'a box')} a ${op.value === 'danger' ? 'danger' : 'note'}`
  if (op?.type === 'set' && op.path.endsWith('.at'))
    return `Move ${nameOf(subject, op.path.split('.')[0] ?? '', 'a box')}`
  return 'A change to the subject'
}

export const cancel = () => useGestures.setState({ confirming: null })

/** Entries the owner refused to take back with `conflict`: the next undo or redo skips them ("Undo and redo"). */
const blocked = new Set<number>()
let turn: Promise<unknown> = Promise.resolve()

const said = (text: string) => useGestures.setState({ said: text })
const entryAt = (log: readonly Entry[], v: number) => log.find((entry) => entry.v === v)

/** The text an item had when it was last written whole: what to call a box an agent deleted since. */
function lastText(log: readonly Entry[], id: string): string {
  for (const { patch } of log.toReversed()) {
    for (const { path, from } of patch) {
      const text = path === `${id}.$item` ? field(from, 'text') : ''
      if (text) return `“${text}”`
    }
  }
  return id
}

/**
 * Ctrl-Z, and Shift-Ctrl-Z for `redo`: takes back the user's latest entry still on its stack, once every gesture
 * before it is saved. An entry with nothing left to take back, or whose result would not hold, gives way to the one
 * below it in the same keystroke; a `conflict` says who changed what and stops, and the next keystroke tries the
 * entry below. Resolves to the boxes the entry changed, to show one.
 */
export function takeBack(type: Revert['type']): Promise<Id[]> {
  const done = type === 'undo' ? 'Undone' : 'Redone'
  const attempt = async ([v, ...below]: number[]): Promise<Id[]> => {
    if (v === undefined) {
      said(type === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.')
      return []
    }
    const { log, display: before } = syncState()
    const entry = entryAt(log, v)
    const first = entry?.ops[0]
    const original = first?.type === 'undo' ? entryAt(log, first.v) : entry
    if (!original) return attempt(below)
    const outcome = await revert(type, v)
    if (outcome === 'unsaved') return []
    if (outcome === 'saved') {
      await caughtUp()
      said(`${done}: ${gesture(original.ops, before)}.`)
      return original.patch.flatMap(({ path }) => parseId(path.split('.')[0] ?? '') ?? [])
    }
    if (outcome.error === 'nothing-to-undo' || outcome.error === 'cannot-undo') return attempt(below)
    if (outcome.error !== 'conflict') {
      said(`Not ${done.toLowerCase()}: aplat refused it (${outcome.error}).`)
      return []
    }
    blocked.add(v)
    const item = field(outcome.detail, 'item')
    const id = parseId(item)
    const now = syncState().display
    const gone = id !== null && !(id in now.items)
    const name = gone ? lastText(syncState().log, item) : nameOf(now, item, item)
    said(
      `Not ${done.toLowerCase()}: the agent ${gone ? 'deleted' : 'changed'} ${name} after it. ${type === 'undo' ? 'Undo' : 'Redo'} again to take back the one before.`,
    )
    return id && !gone ? [id] : []
  }
  const run = async (): Promise<Id[]> => {
    await caughtUp()
    const { log, link } = syncState()
    if (link === 'stopped') return []
    const stack = stacks(log, 'user')[type]
    return attempt(stack.filter((v) => !blocked.has(v)).toReversed())
  }
  const next = turn.then(run)
  turn = next.catch(() => [])
  return next
}
