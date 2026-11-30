// The user's commands, one table: the keyboard, the context menu and the toolbar read it (tldraw's actions,
// docs/sources.md).
import type { BranchIndex, Fork, Id, Item, Point, Subject } from '@aplat/engine'
import { syncState } from '../sync/page.ts'
import {
  acceptRecommendations,
  createBox,
  decide,
  deleteBoxes,
  detach,
  frameBoxes,
  handTo,
  keepBranch,
  pickTool,
  recommend,
  reopen,
  setIrreversible,
  startEdit,
  swapKind,
  takeBack,
  toFork,
  toOutcome,
  useGestures,
  type Tool,
} from './gestures.ts'
import { view } from './view.ts'
import { MENU, TOOLS } from './words.ts'

/**
 * What a command acts on: the box with the focus, the one box selected, or the one the menu opened on, if any; `self`
 * when no button has the focus; `at` where the menu opened.
 */
export type Target = { box: Id | null; self: boolean; at?: Point }

type Command = {
  /** The keys that run it, as `chord` writes a key press: `Mod+Shift+Z`, `Shift+1`, `1`, `Escape`. */
  keys: readonly string[]
  /** `box`: only on a box; `self`: only without a button focused, so Enter on a button still presses it. */
  on: 'box' | 'self' | 'page'
  /** Keys only: whether it applies now; a command that does not leaves its key to the next one. */
  when?: (item: Item | undefined) => boolean
  /** It changes the subject, so a stopped page offers it disabled. */
  writes?: true
  /** How the context menu offers it on its target, if it offers it there. */
  label?: (item: Item | undefined) => string | null
  /** The menu separates the groups. */
  group: 'decide' | 'advise' | 'write' | 'reshape' | 'view' | 'history'
  run: (target: Target) => void
}

/** The key of each tool. */
export const KEY = {
  select: 'V',
  fork: 'Q',
  outcome: 'I',
  note: 'N',
  danger: 'D',
  frame: 'E',
  link: 'L',
} as const satisfies Record<Tool, string>

const itemAt = ({ box }: Target): Item | undefined => (box ? syncState().display.items[box] : undefined)

/** A fork the user decides. */
const mine = (item: Item | undefined): Fork | null => (item?.kind === 'fork' && item.decidedBy === 'user' ? item : null)

/** A box a note or a danger hangs on. */
const holds = (item: Item | undefined) => item?.kind === 'fork' || item?.kind === 'outcome'

/** A command on one box, offered where `label` names it. */
const onBox = (
  group: Command['group'],
  label: (item: Item | undefined) => string | null,
  run: (box: Id, item: Item) => void,
  keys: readonly string[] = [],
): Command => ({
  keys,
  on: 'box',
  writes: true,
  group,
  label,
  run: (target) => {
    const item = itemAt(target)
    if (target.box && item) run(target.box, item)
  },
})

const decideBranch = (branch: BranchIndex): Command =>
  onBox(
    'decide',
    (item) => {
      const fork = mine(item)
      return fork && fork.chosen !== branch ? MENU.decide(fork.branches[branch].label) : null
    },
    (box) => decide(box, branch),
    [String(branch + 1)],
  )

const recommendBranch = (branch: BranchIndex): Command =>
  onBox(
    'advise',
    (item) => {
      const fork = mine(item)
      return fork && fork.recommended !== branch ? MENU.recommend(fork.branches[branch].label) : null
    },
    (box) => recommend(box, branch),
  )

const keepOnly = (branch: BranchIndex): Command =>
  onBox(
    'reshape',
    (item) => (item?.kind === 'fork' ? MENU.keep(item.branches[branch].label) : null),
    (box) => keepBranch(box, branch),
  )

const create = (kind: 'fork' | 'outcome' | 'note' | 'danger' | 'frame'): Command => ({
  keys: [],
  on: 'page',
  writes: true,
  group: 'write',
  label: (item) => {
    if (item) return null
    const name = TOOLS[kind].toLowerCase()
    return kind === 'note' || kind === 'danger' ? MENU.free(name) : MENU.newHere(name)
  },
  run: (target) => createBox(kind, null, target.at ?? view.center()),
})

const attach = (kind: 'note' | 'danger'): Command => ({
  ...onBox(
    'write',
    (item) => (holds(item) ? MENU.attach(kind) : null),
    (box) => createBox(kind, box, null),
    [KEY[kind]],
  ),
  when: holds,
})

const tool = (kind: Tool): Command => ({ keys: [KEY[kind]], on: 'page', group: 'write', run: () => pickTool(kind) })

const selection = () => useGestures.getState().selection

const COMMANDS: readonly Command[] = [
  decideBranch(0),
  decideBranch(1),
  onBox(
    'decide',
    (item) => (item?.kind === 'fork' && item.chosen !== null ? MENU.reopen : null),
    (box) => reopen(box),
    ['0'],
  ),
  recommendBranch(0),
  recommendBranch(1),
  onBox(
    'advise',
    (item) => (item?.kind === 'fork' ? MENU.irreversible(item.irreversible) : null),
    (box, item) => item.kind === 'fork' && setIrreversible(box, !item.irreversible),
  ),
  onBox(
    'advise',
    (item) => (item?.kind === 'fork' ? MENU.hand(item.decidedBy === 'user') : null),
    (box, item) => item.kind === 'fork' && handTo(box, item.decidedBy === 'user' ? 'world' : 'user'),
  ),
  create('fork'),
  create('outcome'),
  create('note'),
  create('danger'),
  create('frame'),
  attach('note'),
  attach('danger'),
  // Used from the keyboard, a tool puts its box in the middle of the view.
  {
    keys: ['Enter'],
    on: 'page',
    writes: true,
    group: 'write',
    when: () => !['select', 'link'].includes(useGestures.getState().tool),
    run: () => {
      const { tool: kind } = useGestures.getState()
      if (kind !== 'select' && kind !== 'link') createBox(kind, null, view.center())
    },
  },
  {
    keys: ['Enter'],
    on: 'self',
    writes: true,
    group: 'write',
    label: (item) => (item ? MENU.edit : null),
    run: ({ box }) => box && startEdit(box),
  },
  onBox(
    'reshape',
    (item) => (item?.kind === 'outcome' ? MENU.toFork : null),
    (box) => toFork(box),
  ),
  onBox(
    'reshape',
    (item) => (item?.kind === 'note' || item?.kind === 'danger' ? MENU.swap(item.kind) : null),
    (box) => swapKind(box),
  ),
  onBox(
    'reshape',
    (item) => ((item?.kind === 'note' || item?.kind === 'danger') && item.on ? MENU.detach : null),
    (box) => detach(box),
  ),
  keepOnly(0),
  keepOnly(1),
  onBox(
    'reshape',
    (item) => (item?.kind === 'fork' ? MENU.toOutcome : null),
    (box) => toOutcome(box),
  ),
  {
    keys: ['Delete', 'Backspace'],
    on: 'page',
    when: () => selection().length > 0,
    writes: true,
    group: 'reshape',
    label: (item) => (item ? MENU.delete : null),
    run: ({ box }) => {
      const chosen = selection()
      deleteBoxes(box && !chosen.includes(box) ? [box] : chosen)
    },
  },
  {
    keys: ['Mod+Alt+G'],
    on: 'page',
    when: () => selection().length > 0,
    writes: true,
    group: 'reshape',
    label: () => (selection().length > 1 ? MENU.frameSelection : null),
    run: () => frameBoxes(selection()),
  },
  ...(['select', 'fork', 'outcome', 'note', 'danger', 'frame', 'link'] as const).map(tool),
  {
    keys: [],
    on: 'page',
    writes: true,
    group: 'view',
    label: (item) => (item ? null : MENU.accept),
    run: () => acceptRecommendations(),
  },
  {
    keys: ['Shift+T'],
    on: 'page',
    writes: true,
    group: 'view',
    label: (item) => (item ? null : MENU.tidy),
    run: () => view.tidy(),
  },
  {
    keys: ['Shift+2'],
    on: 'page',
    group: 'view',
    label: (item) => (item ? MENU.zoomBox : null),
    run: () => view.fitSelection(),
  },
  { keys: ['Shift+1'], on: 'page', group: 'view', label: () => MENU.fit, run: () => view.fit() },
  { keys: ['Mod+A'], on: 'page', group: 'view', run: () => view.selectAll() },
  {
    keys: ['Mod+Z'],
    on: 'page',
    writes: true,
    group: 'history',
    label: () => MENU.undo,
    run: () => void takeBack('undo').then(view.show),
  },
  {
    keys: ['Mod+Shift+Z'],
    on: 'page',
    writes: true,
    group: 'history',
    label: () => MENU.redo,
    run: () => void takeBack('redo').then(view.show),
  },
  {
    keys: ['Escape'],
    on: 'page',
    group: 'view',
    run: () => (useGestures.getState().tool === 'select' ? view.select([]) : pickTool('select')),
  },
]

type Press = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

/** A key press as the table writes it: Mod for Ctrl or Cmd, Alt, Shift, then the key, a digit by its place. */
export function chord(event: Press) {
  const digit = /^Digit(\d)$/.exec(event.code)?.[1]
  // With Alt held, a letter key may write another character: the table reads its place.
  const letter = event.altKey ? /^Key([A-Z])$/.exec(event.code)?.[1] : undefined
  const key = digit ?? letter ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key)
  return [event.ctrlKey || event.metaKey ? 'Mod' : '', event.altKey ? 'Alt' : '', event.shiftKey ? 'Shift' : '', key]
    .filter(Boolean)
    .join('+')
}

/** The command a key press runs on its target, if any. */
export function commandFor(pressed: string, target: Target): Command | undefined {
  const item = itemAt(target)
  return COMMANDS.find(
    (command) =>
      command.keys.includes(pressed) &&
      (command.on === 'page' || (target.box !== null && (command.on === 'box' || target.self))) &&
      (command.when?.(item) ?? true),
  )
}

/** What the context menu offers on a target of the subject, in the table's order, each with its label. */
export function menuFor({ box }: Target, subject: Subject): { command: Command; label: string }[] {
  const item = box ? subject.items[box] : undefined
  return COMMANDS.flatMap((command) => {
    if (command.on !== 'page' && !item) return []
    const label = command.label?.(item) ?? null
    return label === null ? [] : [{ command, label }]
  })
}

/** What the context menu offers on a branch: deciding it, recommending it, keeping only it. */
export function menuForBranch(branch: BranchIndex, item: Item | undefined): { command: Command; label: string }[] {
  return [decideBranch(branch), recommendBranch(branch), keepOnly(branch)].flatMap((command) => {
    const label = command.label?.(item) ?? null
    return label === null ? [] : [{ command, label }]
  })
}
