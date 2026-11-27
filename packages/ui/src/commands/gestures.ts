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
  type Item,
  type Op,
  type Ops,
  type Point,
  type Revert,
  type Subject,
} from '@aplat/engine'
import { create } from 'zustand'
import { caughtUp, revert, send, syncState } from '../sync/page.ts'
import { field } from '../sync/store.ts'
import { view } from './view.ts'
import { freshId } from './ids.ts'
import { GESTURE, NEW, quote, SAID, TAKEN } from './words.ts'

type Gestures = {
  /**
   * The irreversible decision waiting for its second gesture; `confirm`, when an undo or a redo would make it, sends
   * that instead of a decision.
   */
  confirming: { fork: Id; branch: BranchIndex; confirm?: () => void; opener: HTMLElement | null } | null
  /** The last announcement, read out by the canvas's live region. */
  said: string
  /** The box whose text the user is writing on the canvas. */
  editing: Id | null
  /** The box selected on the canvas, which the inspector shows. */
  selected: Id | null
  /** The framing sheet is open: the subject's title and terms, for the user to change. */
  framing: boolean
  /** The branch label under the pointer, and the one with the focus: the canvas shows the first one's projection. */
  pointer: Projecting | null
  focus: Projecting | null
}

type Projecting = { fork: Id; branch: BranchIndex }

export const useGestures = create<Gestures>(() => ({
  confirming: null,
  said: '',
  editing: null,
  selected: null,
  framing: false,
  pointer: null,
  focus: null,
}))

/** The branch whose projection shows: the one under the pointer, else the one with the focus. */
export const projected = ({ pointer, focus }: Gestures) => pointer ?? focus

export const project = (by: 'pointer' | 'focus', fork: Id, branch: BranchIndex) =>
  useGestures.setState({ [by]: { fork, branch } })

export const unproject = (by: 'pointer' | 'focus') => useGestures.setState({ [by]: null })

const outcomes = (subject: Subject, ids: Iterable<Id>) =>
  [...ids].filter((id) => subject.items[id]?.kind === 'outcome').length

/** The verdict as it is said when it appears: the one outcome, or how many are still possible. */
function decidedLine(subject: Subject): string {
  const found = verdict(subject)
  if (!found) return ''
  const [only, ...others] = found.outcomes
  const text = only && others.length === 0 ? subject.items[only]?.text : undefined
  return SAID.everythingDecided(text, found.outcomes.length)
}

/** Decides a fork; on an irreversible one, the first call asks and the second, with `confirmed`, decides. */
export function decide(id: Id, branch: BranchIndex, confirmed = false): void {
  const { display, live: before, link } = syncState()
  const fork = display.items[id]
  if (link === 'stopped' || fork?.kind !== 'fork' || fork.decidedBy === 'world' || fork.chosen === branch) return
  if (fork.irreversible && !confirmed) {
    useGestures.setState({ confirming: { fork: id, branch, opener: focused() } })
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
        ? SAID.decided(fork.text, fork.branches[branch].label, fell, verdictLine)
        : SAID.notDecided(fork.text),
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
      said: accepted ? SAID.reopened(fork.text, back) : SAID.notReopened(fork.text),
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
      said: accepted ? SAID.swapped(item.text, kind) : SAID.notSwapped(item.text, item.kind),
    }),
  )
}

export const nameOf = (subject: Subject, raw: string, otherwise: string) => {
  const id = parseId(raw)
  const text = id ? subject.items[id]?.text : undefined
  return text ? quote(text) : raw || otherwise
}

/** A gesture as the user made it, for what the owner never confirmed and for what an undo takes back. */
export function gesture(ops: Ops, subject: Subject): string {
  const [op] = ops
  if (op?.type === 'undo' || op?.type === 'redo') return GESTURE[op.type]
  const name = (id: Id) => nameOf(subject, id, id)
  if (op?.type === 'decide') {
    const fork = subject.items[op.fork]
    const label = fork?.kind === 'fork' ? quote(fork.branches[op.branch].label) : GESTURE.branch(op.branch)
    return GESTURE.decide(label, name(op.fork))
  }
  if (op?.type === 'reopen') return GESTURE.reopen(name(op.fork))
  if (op?.type === 'done') return GESTURE.done
  if (op?.type === 'set' && op.path.endsWith('.kind'))
    return GESTURE.swap(
      nameOf(subject, op.path.split('.')[0] ?? '', GESTURE.box),
      op.value === 'danger' ? 'danger' : 'note',
    )
  if (op?.type === 'set' && op.path.endsWith('.at'))
    return GESTURE.move(nameOf(subject, op.path.split('.')[0] ?? '', GESTURE.box))
  return GESTURE.other
}

export const cancel = () => useGestures.setState({ confirming: null })

/** What has the focus when a gesture opens a dialog, to give it back once the dialog closes. */
const focused = () => (document.activeElement instanceof HTMLElement ? document.activeElement : null)

/**
 * Creates a box, at `at` or, for a note or a danger, under the box it is `on`; then opens its text for writing. A
 * fork comes with its two branches leading nowhere yet, for the user or the agent to connect.
 */
export function createBox(kind: Item['kind'], on: Id | null, at: Point | null): void {
  const { display, link } = syncState()
  if (link === 'stopped') return
  const id = freshId(display, kind)
  const text = NEW[kind]
  // A box created where another already starts goes a step down and right, so two in a row never hide each other.
  const taken = (spot: Point) =>
    Object.values(display.items).some(
      (one) => one.at && Math.abs(one.at.x - spot.x) < 8 && Math.abs(one.at.y - spot.y) < 8,
    )
  let spot = at
  while (spot && taken(spot)) spot = { x: spot.x + 24, y: spot.y + 24 }
  const item: Item =
    kind === 'fork'
      ? {
          kind,
          text,
          decidedBy: 'user',
          irreversible: false,
          premortem: null,
          recommended: null,
          chosen: null,
          branches: [
            { label: NEW.yes, to: null },
            { label: NEW.no, to: null },
          ],
          at: spot,
        }
      : kind === 'note' || kind === 'danger'
        ? { kind, text, on, at: on ? null : spot }
        : kind === 'frame'
          ? { kind, text, at: spot, size: { w: 400, h: 260 } }
          : { kind, text, at: spot }
  void send([{ type: 'create', id, item }])
  useGestures.setState({ editing: id, said: SAID.created(kind) })
}

/**
 * Deletes a box, and with it the notes and dangers attached to it; the branches that led to it lead nowhere. Said once
 * the owner holds it; Ctrl-Z brings it all back.
 */
export function deleteBox(id: Id): void {
  const { display, link } = syncState()
  const item = display.items[id]
  if (link === 'stopped' || !item) return
  const saved = send([{ type: 'delete', id }])
  void saved.then((accepted) =>
    useGestures.setState({ said: accepted ? SAID.deleted(item.text) : SAID.notDeleted(item.text) }),
  )
}

/** Points a fork's branch at a box, as the user drags it there. Refused when it would close a loop, as any request. */
export function connectBranch(fork: Id, branch: BranchIndex, to: Id): void {
  const { display, link } = syncState()
  const from = display.items[fork]
  const target = display.items[to]
  if (link === 'stopped' || from?.kind !== 'fork' || !target || from.branches[branch].to === to) return
  const saved = send([{ type: 'connect', fork, branch, to }])
  const label = from.branches[branch].label
  void saved.then((accepted) =>
    useGestures.setState({
      said: accepted
        ? SAID.connected(label, target.text)
        : SAID.notConnected(label, field(syncState().refusal?.detail ?? null, 'reason') === 'no-cycle'),
    }),
  )
}

/** A branch dropped on nothing: an outcome is born where it was dropped, the branch leading to it, its text open. */
export function branchToNew(fork: Id, branch: BranchIndex, at: Point): void {
  const { display, link } = syncState()
  if (link === 'stopped' || display.items[fork]?.kind !== 'fork') return
  const id = freshId(display, 'outcome')
  void send([
    { type: 'create', id, item: { kind: 'outcome', text: NEW.outcome, at } },
    { type: 'connect', fork, branch, to: id },
  ])
  useGestures.setState({ editing: id, said: SAID.created('outcome') })
}

/** Attaches a note or a danger to the box it is dragged to. */
export function attach(id: Id, on: Id): void {
  const { display, link } = syncState()
  const item = display.items[id]
  const target = display.items[on]
  if (link === 'stopped' || (item?.kind !== 'note' && item?.kind !== 'danger') || !target || item.on === on) return
  const saved = send([{ type: 'set', path: `${id}.on`, value: on }])
  void saved.then((accepted) =>
    useGestures.setState({ said: accepted ? SAID.attached(item.text, target.text) : SAID.notAttached(item.text) }),
  )
}

/** A frame resized: where it now starts and its size, one request. */
export function resizeFrame(id: Id, at: Point, size: { w: number; h: number }): void {
  const { link } = syncState()
  if (link === 'stopped') return
  void send([
    { type: 'set', path: `${id}.at`, value: { x: Math.round(at.x), y: Math.round(at.y) } },
    { type: 'set', path: `${id}.size`, value: { w: Math.round(size.w), h: Math.round(size.h) } },
  ])
}

/** Changes fields of the subject from a panel: one request, as the user made the change. Resolves to whether it was kept. */
export function change(ops: Op[]): Promise<boolean> {
  return syncState().link !== 'stopped' && ops.length > 0 ? send(ops) : Promise.resolve(false)
}

/** Opens a box's text for writing on the canvas. */
export function startEdit(id: Id): void {
  const { display, link } = syncState()
  if (link !== 'stopped' && display.items[id]) useGestures.setState({ editing: id })
}

/**
 * Closes the text being written: `text` is what to keep, `null` to drop the writing. A text left blank or unchanged
 * changes nothing; another is one `set`, said once the owner holds it.
 */
export function finishEdit(id: Id, text: string | null): void {
  useGestures.setState({ editing: null })
  const item = syncState().display.items[id]
  const kept = text?.trim() ?? ''
  if (!item || !kept || kept === item.text) return
  const saved = send([{ type: 'set', path: `${id}.text`, value: kept }])
  void saved.then((accepted) =>
    useGestures.setState({ said: accepted ? SAID.written(kept) : SAID.notWritten(item.text) }),
  )
}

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
      if (text) return quote(text)
    }
  }
  return id
}

/**
 * The irreversible fork, undecided now, that taking back `entry` would decide again: the revert puts back each value
 * the entry changed from, an undo's entry being the gesture and a redo's the undo it reverts.
 */
function decidesAgain(entry: Entry | undefined, subject: Subject): { fork: Id; branch: BranchIndex } | null {
  for (const { path, from } of entry?.patch ?? []) {
    const id = path.endsWith('.chosen') ? parseId(path.split('.')[0] ?? '') : null
    const fork = id ? subject.items[id] : undefined
    if (id && fork?.kind === 'fork' && fork.irreversible && fork.chosen === null && (from === 0 || from === 1))
      return { fork: id, branch: from }
  }
  return null
}

/**
 * Ctrl-Z, and Shift-Ctrl-Z for `redo`: takes back the user's latest entry still on its stack, once every gesture
 * before it is saved. An entry with nothing left to take back, or whose result would not hold, gives way to the one
 * below it in the same keystroke; a `conflict` says who changed what and stops, and the next keystroke tries the
 * entry below. Resolves to the boxes the entry changed, to show one.
 */
export function takeBack(type: Revert['type'], confirmed?: number): Promise<Id[]> {
  const attempt = async ([v, ...below]: number[]): Promise<Id[]> => {
    if (v === undefined) {
      said(TAKEN.nothing(type))
      return []
    }
    const { log, display: before } = syncState()
    const entry = entryAt(log, v)
    const first = entry?.ops[0]
    const original = first?.type === 'undo' ? entryAt(log, first.v) : entry
    if (!original) return attempt(below)
    // Deciding an irreversible fork again takes the same second gesture as deciding it: the pre-mortem first.
    const again = confirmed === v ? null : decidesAgain(entry, before)
    if (again) {
      useGestures.setState({
        confirming: { ...again, confirm: () => void takeBack(type, v).then(view.show), opener: focused() },
      })
      return []
    }
    const outcome = await revert(type, v)
    if (outcome === 'unsaved') return []
    if (outcome === 'saved') {
      await caughtUp()
      said(TAKEN.done(type, gesture(original.ops, before)))
      return original.patch.flatMap(({ path }) => parseId(path.split('.')[0] ?? '') ?? [])
    }
    if (outcome.error === 'nothing-to-undo' || outcome.error === 'cannot-undo') return attempt(below)
    if (outcome.error !== 'conflict') {
      said(TAKEN.refused(type, outcome.error))
      return []
    }
    blocked.add(v)
    const item = field(outcome.detail, 'item')
    const id = parseId(item)
    const now = syncState().display
    const gone = id !== null && !(id in now.items)
    const name = gone ? lastText(syncState().log, item) : nameOf(now, item, item)
    said(TAKEN.blocked(type, gone, name))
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
