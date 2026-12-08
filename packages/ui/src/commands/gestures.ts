// The user's decisions as the canvas takes them: a branch hovered or focused shows what deciding it would reject,
// an irreversible fork asks a second gesture that quotes its pre-mortem, and each decision is announced with what it
// rejected.
import {
  followRecommendations,
  hasPremortem,
  parseId,
  replace,
  stacks,
  verdict,
  type BranchIndex,
  type Entry,
  type Fork,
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

/** Fields of the sheet a gesture gives the focus to. */
export const FIELD = { premortem: 'sheet-premortem', destination: 'sheet-destination' }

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
  /** The boxes selected on the canvas, which the sheet shows. */
  selection: readonly Id[]
  /** What the pointer does on the canvas: select and move, put a new box where it clicks, or link two boxes. */
  tool: Tool
  /** The boxes a decision rejected are not drawn. */
  hiding: boolean
  /** How far the canvas is zoomed, 1 at 100%. */
  zoom: number
  /** A line shown at the bottom of the canvas for a moment: what a gesture did, or what it needs first. */
  shown: string
  /** The branch label under the pointer, and the one with the focus: the canvas shows the first one's projection. */
  pointer: Projecting | null
  focus: Projecting | null
}

type Projecting = { fork: Id; branch: BranchIndex }

export type Tool = 'select' | Item['kind'] | 'link'

export const useGestures = create<Gestures>(() => ({
  confirming: null,
  said: '',
  editing: null,
  selection: [],
  tool: 'select',
  hiding: false,
  zoom: 1,
  shown: '',
  pointer: null,
  focus: null,
}))

/** The branch whose projection shows: the one under the pointer, else the one with the focus. */
export const projected = ({ pointer, focus }: Gestures) => pointer ?? focus

export const project = (by: 'pointer' | 'focus', fork: Id, branch: BranchIndex) =>
  useGestures.setState({ [by]: { fork, branch } })

export const unproject = (by: 'pointer' | 'focus') => useGestures.setState({ [by]: null })

/** The one box selected, when one is. */
export const selectedBox = ({ selection }: Gestures): Id | null =>
  selection.length === 1 ? (selection[0] ?? null) : null

export const pickTool = (tool: Tool) => useGestures.setState({ tool })

let fading: ReturnType<typeof setTimeout> | undefined

/** Says a line and shows it for a moment. */
function show(line: string): void {
  clearTimeout(fading)
  useGestures.setState({ said: line, shown: line })
  fading = setTimeout(() => useGestures.setState({ shown: '' }), 2800)
}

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

/**
 * Decides a fork; deciding for the branch already chosen reopens it. On an irreversible fork, the first call asks for
 * its pre-mortem when it has none, else for a second gesture, and `confirmed` decides.
 */
export function decide(id: Id, branch: BranchIndex, confirmed = false): void {
  const { display, live: before, link } = syncState()
  const fork = display.items[id]
  if (link === 'stopped' || fork?.kind !== 'fork' || fork.decidedBy === 'world') return
  if (fork.chosen === branch) return reopen(id)
  if (fork.irreversible && !hasPremortem(fork)) {
    view.select([id])
    show(SAID.premortemFirst)
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(FIELD.premortem)?.focus()))
    return
  }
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

/** Where the two outcomes of a new fork go, beside it: one column right, level with each branch. */
const beside = (at: Point, branch: BranchIndex): Point => ({ x: at.x + 400, y: at.y - 20 + branch * 88 })

/** A fork nobody decided yet, its two branches leading to two outcomes to write, and those outcomes. */
function newFork(subject: Subject, id: Id, text: string, at: Point): Op[] {
  const ends = ([0, 1] as const).map((branch) => {
    const end = freshId(subject, 'outcome', branch + 1)
    const item: Item = { kind: 'outcome', text: NEW.unwritten, at: beside(at, branch) }
    return { end, create: { type: 'create', id: end, item } as const }
  })
  const fork: Fork = {
    kind: 'fork',
    text,
    decidedBy: 'user',
    irreversible: false,
    premortem: null,
    opposite: null,
    tripwire: null,
    probe: null,
    recommended: null,
    chosen: null,
    branches: [
      { label: NEW.yes, to: ends[0]?.end ?? null },
      { label: NEW.no, to: ends[1]?.end ?? null },
    ],
    at,
  }
  return [...ends.map(({ create: op }) => op), { type: 'create', id, item: fork }]
}

/**
 * Creates a box, at `at` or, for a note or a danger, under the box it is `on`; then opens its text for writing. A
 * fork comes with two outcomes to write, one per branch. The tool goes back to selecting.
 */
export function createBox(kind: Item['kind'], on: Id | null, at: Point | null): void {
  const { display, link } = syncState()
  if (link === 'stopped') return
  const id = freshId(display, kind)
  const text = NEW[kind]
  const ops: Op[] =
    kind === 'fork'
      ? newFork(display, id, text, at ?? view.center())
      : [
          {
            type: 'create',
            id,
            item:
              kind === 'note' || kind === 'danger'
                ? { kind, text, on, at: on ? null : at }
                : kind === 'frame'
                  ? { kind, text, at, size: { w: 400, h: 260 } }
                  : { kind, text, at },
          },
        ]
  void send(ops)
  useGestures.setState({ editing: id, tool: 'select', said: SAID.created(kind) })
}

/**
 * Deletes boxes, and with them the notes and dangers attached to them; the branches that led to them lead nowhere.
 * Said once the owner holds it; Ctrl-Z brings it all back.
 */
export function deleteBoxes(ids: readonly Id[]): void {
  const { display, link } = syncState()
  const items = ids.flatMap((id) => display.items[id] ?? [])
  if (link === 'stopped' || items.length === 0) return
  // A note hung on a deleted box goes with it: deleting it as well would name a box already gone.
  const all = new Set(ids)
  const ops = ids.flatMap((id): Op[] => {
    const item = display.items[id]
    if (!item) return []
    const on = item.kind === 'note' || item.kind === 'danger' ? item.on : null
    return on && all.has(on) ? [] : [{ type: 'delete', id }]
  })
  const what = items.length === 1 ? quote(items[0]?.text ?? '') : SAID.boxes(items.length)
  void send(ops).then((accepted) =>
    useGestures.setState({ said: accepted ? SAID.deleted(what) : SAID.notDeleted(what) }),
  )
}

/** Puts `to` where `id` stood, or nothing, after `created`: one request, one undo. */
const putInPlace = (id: Id, to: Id | null, created: Op[] = []): Promise<boolean> =>
  send([...created, ...replace(syncState().display, id, to)])

/** Keeps one branch of a fork: what it leads to takes the fork's place. */
export function keepBranch(id: Id, branch: BranchIndex): void {
  const { display, link } = syncState()
  const fork = display.items[id]
  if (link === 'stopped' || fork?.kind !== 'fork') return
  const { to, label } = fork.branches[branch]
  void putInPlace(id, to).then((kept) => {
    useGestures.setState({ said: kept ? SAID.keptBranch(label, fork.text) : SAID.notChanged(fork.text) })
    return kept && to && view.select([to])
  })
}

/** Turns a fork into an outcome, in its place. */
export function toOutcome(id: Id): void {
  const { display, link } = syncState()
  const fork = display.items[id]
  if (link === 'stopped' || fork?.kind !== 'fork') return
  const end = freshId(display, 'outcome')
  const item: Item = { kind: 'outcome', text: fork.text.replace(/\s*\?+$/, ''), at: view.at(id) }
  void putInPlace(id, end, [{ type: 'create', id: end, item }]).then((kept) => {
    useGestures.setState({ said: kept ? SAID.nowOutcome(fork.text) : SAID.notChanged(fork.text) })
    return kept && view.select([end])
  })
}

/** Turns an outcome into a fork, in its place, with two outcomes to write, and opens its question for writing. */
export function toFork(id: Id): void {
  const { display, link } = syncState()
  const item = display.items[id]
  if (link === 'stopped' || item?.kind !== 'outcome') return
  const fork = freshId(display, 'fork')
  const text = `${item.text.replace(/\s*\?+$/, '')}?`
  void putInPlace(id, fork, newFork(display, fork, text, view.at(id) ?? view.center())).then((kept) =>
    useGestures.setState(
      kept ? { editing: fork, said: SAID.nowFork(item.text) } : { said: SAID.notChanged(item.text) },
    ),
  )
}

/** Decides every open fork the way the agent recommends, the irreversible ones aside, in one request. */
export function acceptRecommendations(): void {
  const { display, link } = syncState()
  if (link === 'stopped') return
  const { ops, left } = followRecommendations(display)
  if (ops.length === 0) return show(SAID.accepted(0, left.length))
  void send(ops).then((kept) => kept && show(SAID.accepted(ops.length, left.length)))
}

/** Has the agent's advice be this branch, or none. */
export function recommend(id: Id, branch: BranchIndex | null): void {
  void change([{ type: 'set', path: `${id}.recommended`, value: branch }])
}

/** Hands a fork to the world or back to the user. The world neither decides now nor takes advice. */
export function handTo(id: Id, by: Fork['decidedBy']): void {
  const fork = syncState().display.items[id]
  if (fork?.kind !== 'fork' || fork.decidedBy === by) return
  const set: Op = { type: 'set', path: `${id}.decidedBy`, value: by }
  const reset: Op[] =
    by === 'user'
      ? []
      : [
          ...(fork.chosen === null ? [] : [{ type: 'reopen', fork: id } as const]),
          { type: 'set', path: `${id}.recommended`, value: null },
        ]
  void change([...reset, set])
}

export function setIrreversible(id: Id, irreversible: boolean): void {
  void change([{ type: 'set', path: `${id}.irreversible`, value: irreversible }])
}

/** Takes a note or a danger off its box. */
export function detach(id: Id): void {
  void change([{ type: 'set', path: `${id}.on`, value: null }])
}

/** Draws a frame around boxes, with the notes and dangers on them. */
export function frameBoxes(ids: readonly Id[]): void {
  const { display, link } = syncState()
  const around = view.around(ids)
  if (link === 'stopped' || !around) return
  const id = freshId(display, 'frame')
  const item: Item = { kind: 'frame', text: NEW.frame, ...around }
  void send([{ type: 'create', id, item }])
  useGestures.setState({ editing: id, said: SAID.created('frame') })
}

/** Links two boxes: a fork's free branch leads to the other box, a note or a danger hangs on it. */
export function linkBoxes(from: Id, to: Id): void {
  const { items } = syncState().display
  const [a, b] = [items[from], items[to]]
  if (!a || !b || from === to || a.kind === 'frame' || b.kind === 'frame') return
  if (a.kind === 'note' || a.kind === 'danger') return attach(from, to)
  if (b.kind === 'note' || b.kind === 'danger') return attach(to, from)
  if (a.kind !== 'fork') return show(SAID.linkFrom)
  const free = a.branches.findIndex((branch) => branch.to === null)
  if (free < 0) return show(SAID.noFreeBranch)
  connectBranch(from, free === 0 ? 0 : 1, to)
}

/** Points a fork's branch at a box, as the user drags it there. Refused when it would close a loop, as any request. */
export function connectBranch(fork: Id, branch: BranchIndex, to: Id): void {
  const { display, link } = syncState()
  const from = display.items[fork]
  const target = display.items[to]
  const old = from?.kind === 'fork' ? from.branches[branch].to : null
  if (link === 'stopped' || from?.kind !== 'fork' || !target || old === to) return
  // An outcome nobody wrote, which no branch leads to any more, goes with the branch.
  const leading = Object.values(display.items).flatMap((one) =>
    one.kind === 'fork' ? one.branches.filter((leg) => leg.to === old) : [],
  )
  const unwritten = old !== null && leading.length === 1 && display.items[old]?.text === NEW.unwritten
  const saved = send([
    { type: 'connect', fork, branch, to },
    ...(unwritten ? [{ type: 'delete', id: old } as const] : []),
  ])
  const label = from.branches[branch].label
  void saved.then((accepted) =>
    useGestures.setState({
      said: accepted
        ? SAID.connected(label, target.text)
        : SAID.notConnected(label, field(syncState().refusal?.detail ?? null, 'reason') === 'no-cycle'),
    }),
  )
}

/** Where a branch pointed before `branchToNew` replaced it with a blank outcome, restored if editing is abandoned (#135). */
const priorTarget = new Map<Id, { fork: Id; branch: BranchIndex; to: Id }>()

/** A branch dropped on nothing, or left empty: an outcome is born there, the branch leading to it, its text open. */
export function branchToNew(fork: Id, branch: BranchIndex, at: Point | null): void {
  const { display, link } = syncState()
  const from = display.items[fork]
  if (link === 'stopped' || from?.kind !== 'fork') return
  const id = freshId(display, 'outcome')
  const previous = from.branches[branch].to
  if (previous !== null) priorTarget.set(id, { fork, branch, to: previous })
  void send([
    { type: 'create', id, item: { kind: 'outcome', text: NEW.outcome, at } },
    { type: 'connect', fork, branch, to: id },
  ])
  useGestures.setState({ editing: id, said: SAID.created('outcome') })
}

/** Attaches a note or a danger to the box it is dragged to. */
function attach(id: Id, on: Id): void {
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

/** Nothing selected, the sheet shows the subject: its destination takes the focus. */
export function goToDestination(): void {
  view.select([])
  requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(FIELD.destination)?.focus()))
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
  const prior = priorTarget.get(id)
  priorTarget.delete(id)
  const display = syncState().display
  const item = display.items[id]
  const kept = text?.trim() ?? ''
  // A box created and left without a word is not kept; if a branch was re-pointed to it, restore the prior target.
  if (item && !item.text && !kept) {
    const restore: Op[] =
      prior && display.items[prior.to]
        ? [{ type: 'connect', fork: prior.fork, branch: prior.branch, to: prior.to }]
        : []
    return void send([{ type: 'delete', id }, ...restore])
  }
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
