// The user's commands, one table: the keyboard and the context menu read it, and the toolbar will (tldraw's actions,
// docs/sources.md). The arrow keys stay with the canvas: they walk its branches, they command nothing.
import type { BranchIndex, Id, Item, Point, Subject } from '@aplat/engine'
import { createBox, decide, deleteBox, reopen, startEdit, swapKind, takeBack } from './gestures.ts'
import { view } from './view.ts'
import { MENU, TOOLS } from './words.ts'

/**
 * What a command acts on: the box with the focus, or the one the menu opened on, if any; `self` when the focus is on
 * the box itself, not on a button inside it.
 */
export type Target = { box: Id | null; self: boolean; at?: Point }

export type Command = {
  /** The keys that run it, as `chord` writes a key press: `Mod+Shift+Z`, `Shift+1`, `1`, `Escape`. */
  keys: readonly string[]
  /** `box`: only on a box; `self`: only with the focus on the box itself, so Enter on a button still presses it. */
  on: 'box' | 'self' | 'page'
  /** It changes the subject, so a stopped page offers it disabled. */
  writes?: true
  /** The toolbar offers it as a tool creating this kind. */
  tool?: Item['kind']
  /** How the context menu offers it on its target, if it offers it there. */
  label?: (item: Item | undefined) => string | null
  run: (target: Target) => void
}

/** The key that creates each kind: F a fork, O an outcome, N a note, D a danger, R a frame. */
const KEY: Record<Item['kind'], string> = { fork: 'F', outcome: 'O', note: 'N', danger: 'D', frame: 'R' }

/** A fork the user can still decide this way, and the branch's label. */
const decidable = (item: Item | undefined, branch: BranchIndex) =>
  item?.kind === 'fork' && item.decidedBy === 'user' && item.chosen !== branch ? item.branches[branch].label : null

const decideBranch = (branch: BranchIndex): Command => ({
  keys: [String(branch + 1)],
  on: 'box',
  writes: true,
  label: (item) => {
    const label = decidable(item, branch)
    return label === null ? null : MENU.decide(label)
  },
  run: (target) => {
    if (target.box) decide(target.box, branch)
  },
})

const COMMANDS: readonly Command[] = [
  decideBranch(0),
  decideBranch(1),
  {
    keys: [],
    on: 'box',
    writes: true,
    label: (item) => (item?.kind === 'fork' && item.chosen !== null ? MENU.reopen : null),
    run: (target) => {
      if (target.box) reopen(target.box)
    },
  },
  {
    keys: [],
    on: 'box',
    writes: true,
    label: (item) => (item?.kind === 'note' || item?.kind === 'danger' ? MENU.swap(item.kind) : null),
    run: (target) => {
      if (target.box) swapKind(target.box)
    },
  },
  ...(['fork', 'outcome', 'frame'] as const).map((kind): Command => ({
    keys: [KEY[kind]],
    on: 'page',
    writes: true,
    tool: kind,
    label: (item) => (item ? null : MENU.newHere(TOOLS[kind].toLowerCase())),
    run: (target) => createBox(kind, null, target.at ?? view.center()),
  })),
  ...(['note', 'danger'] as const).map((kind): Command => ({
    keys: [KEY[kind]],
    on: 'box',
    writes: true,
    tool: kind,
    label: (item) => (item?.kind === 'fork' || item?.kind === 'outcome' ? MENU.attach(kind) : null),
    run: (target) => {
      if (target.box) createBox(kind, target.box, null)
    },
  })),
  {
    keys: ['Enter'],
    on: 'self',
    writes: true,
    label: (item) => (item ? MENU.edit : null),
    run: (target) => {
      if (target.box) startEdit(target.box)
    },
  },
  {
    keys: ['Delete', 'Backspace'],
    on: 'self',
    writes: true,
    label: (item) => (item ? MENU.delete : null),
    run: (target) => {
      if (target.box) deleteBox(target.box)
    },
  },
  {
    keys: ['Shift+2'],
    on: 'page',
    label: (item) => (item ? MENU.zoomBox : null),
    run: () => view.fitSelection(),
  },
  { keys: ['Shift+1'], on: 'page', label: () => MENU.fit, run: () => view.fit() },
  { keys: ['Shift+T'], on: 'page', writes: true, label: (item) => (item ? null : MENU.tidy), run: () => view.tidy() },
  {
    keys: ['Mod+Z'],
    on: 'page',
    writes: true,
    label: () => MENU.undo,
    run: () => void takeBack('undo').then(view.show),
  },
  {
    keys: ['Mod+Shift+Z'],
    on: 'page',
    writes: true,
    label: () => MENU.redo,
    run: () => void takeBack('redo').then(view.show),
  },
  {
    keys: ['Escape'],
    on: 'page',
    run: () => view.deselect(),
  },
]

/** A key press as the table writes it: Mod for Ctrl or Cmd, Shift, then the key, a digit by its place on the keyboard. */
export function chord(event: { key: string; code: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) {
  const digit = /^Digit(\d)$/.exec(event.code)?.[1]
  const key = digit ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key)
  return [event.ctrlKey || event.metaKey ? 'Mod' : '', event.shiftKey ? 'Shift' : '', key].filter(Boolean).join('+')
}

/** The command a key press runs on its target, if any. */
export function commandFor(pressed: string, target: Target): Command | undefined {
  return COMMANDS.find(
    (command) =>
      command.keys.includes(pressed) &&
      (command.on === 'page' || (target.box !== null && (command.on === 'box' || target.self))),
  )
}

/** The toolbar's tools, in the table's order, each with its keys. */
export const tools = () => COMMANDS.flatMap((command) => (command.tool ? [{ command, kind: command.tool }] : []))

/** What the context menu offers on a target of the subject, in the table's order, each with its label. */
export function menuFor({ box }: Target, subject: Subject): { command: Command; label: string }[] {
  const item = box ? subject.items[box] : undefined
  return COMMANDS.flatMap((command) => {
    if (command.on !== 'page' && !item) return []
    const label = command.label?.(item) ?? null
    return label === null ? [] : [{ command, label }]
  })
}
