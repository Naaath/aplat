// The user's commands, one table: the keyboard reads it, and the toolbar and the context menu will (tldraw's actions,
// docs/sources.md). The arrow keys stay with the canvas: they walk its branches, they command nothing.
import type { BranchIndex, Id } from '@aplat/engine'
import { cancel, decide, takeBack, useGestures } from './gestures.ts'
import { view } from './view.ts'

/** What a command acts on: the box with the focus, if any. */
type Target = { box: Id | null }

type Command = {
  /** The keys that run it, as `chord` writes a key press: `Mod+Shift+Z`, `Shift+1`, `1`, `Escape`. */
  keys: readonly string[]
  /** `box`: only while a box has the focus. */
  on: 'box' | 'page'
  run: (target: Target) => void
}

const decideBranch = (branch: BranchIndex) => (target: Target) => {
  if (target.box) decide(target.box, branch)
}

const COMMANDS: readonly Command[] = [
  { keys: ['Mod+Z'], on: 'page', run: () => void takeBack('undo').then(view.show) },
  { keys: ['Mod+Shift+Z'], on: 'page', run: () => void takeBack('redo').then(view.show) },
  { keys: ['Shift+1'], on: 'page', run: () => view.fit() },
  { keys: ['Shift+2'], on: 'page', run: () => view.fitSelection() },
  {
    keys: ['Escape'],
    on: 'page',
    run: () => {
      const { confirming } = useGestures.getState()
      if (!confirming) return view.deselect()
      cancel()
      view.show([confirming.fork])
    },
  },
  { keys: ['1'], on: 'box', run: decideBranch(0) },
  { keys: ['2'], on: 'box', run: decideBranch(1) },
]

/** A key press as the table writes it: Mod for Ctrl or Cmd, Shift, then the key, a digit by its place on the keyboard. */
export function chord(event: { key: string; code: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) {
  const digit = /^Digit(\d)$/.exec(event.code)?.[1]
  const key = digit ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key)
  return [event.ctrlKey || event.metaKey ? 'Mod' : '', event.shiftKey ? 'Shift' : '', key].filter(Boolean).join('+')
}

/** The command a key press runs on its target, if any. */
export function commandFor(pressed: string, target: Target): Command | undefined {
  return COMMANDS.find((command) => command.keys.includes(pressed) && (command.on === 'page' || target.box !== null))
}
