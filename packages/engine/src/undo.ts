// Per-actor undo and redo: docs/format.md, "Undo and redo".
import {
  isId,
  type Actor,
  type Change,
  type Entry,
  type Op,
  type Ops,
  type Path,
  type Revert,
  type Subject,
} from './model.ts'
import { read, same, writable, write } from './patch.ts'
import { closes } from './report.ts'

/** An actor's entries it may undo, and its undo entries it may redo, by `v`, oldest first. */
type Stacks = { undo: number[]; redo: number[] }

export const isRevert = (ops: Ops): ops is [Revert] => ops[0]?.type === 'undo' || ops[0]?.type === 'redo'

/**
 * The stacks that replaying the actor's own entries in order gives: a new entry goes on the undo stack and empties
 * the redo stack; an undo takes its entry off the undo stack and goes on the redo stack; a redo takes its undo off
 * the redo stack and puts the original entry back on the undo stack. A `done` goes on neither.
 */
export function stacks(log: readonly Entry[], actor: Actor): Stacks {
  let undo: number[] = []
  let redo: number[] = []
  for (const entry of log) {
    if (entry.actor !== actor || closes(entry)) continue
    if (!isRevert(entry.ops)) {
      undo.push(entry.v)
      redo = []
      continue
    }
    const { type, v } = entry.ops[0]
    if (type === 'undo') {
      undo = undo.filter((at) => at !== v)
      redo.push(entry.v)
      continue
    }
    const undone = log[v - 1]?.ops[0]
    redo = redo.filter((at) => at !== v)
    if (undone?.type === 'undo') undo.push(undone.v)
  }
  return { undo, redo }
}

// `<id>.$item` covers every field path of the item: docs/format.md, "Paths".
const covers = (whole: Path, part: Path) => whole.endsWith('.$item') && part.startsWith(whole.slice(0, -'$item'.length))
const overlaps = (a: Path, b: Path) => a === b || covers(a, b) || covers(b, a)

/**
 * The patch that reverts `target`, newest change first: each path goes back to `from` only where it still holds
 * `to` and no entry of another actor after `target` wrote it, positions included. The others are `kept`.
 */
export function revert(
  subject: Subject,
  log: readonly Entry[],
  actor: Actor,
  target: Entry,
): { patch: Change[]; kept: Path[] } {
  const written = log.slice(target.v).flatMap((entry) => (entry.actor === actor ? [] : entry.patch))
  const now = writable(subject)
  const patch: Change[] = []
  const kept: Path[] = []
  for (const { path, from, to } of target.patch.toReversed()) {
    if (!same(read(now, path), to) || written.some((change) => overlaps(change.path, path))) {
      kept.push(path)
      continue
    }
    patch.push({ path, from: to, to: from })
    write(now, path, from)
  }
  return { patch, kept }
}

/**
 * The inverse of an entry's patch, newest change first, read as operations ("Conflicts"): a created item deleted, a
 * deleted item created again as `before`, the subject before the entry, held it, a branch connected back, any other
 * path set back. `chosen` is left aside: the decision a revert puts back is judged on its own.
 */
export function inverse(patch: readonly Change[], before: Subject): Op[] {
  return patch.toReversed().flatMap(({ path, from }): Op[] => {
    const [id = '', field, index, leaf] = path.split('.')
    if (!isId(id)) return [{ type: 'set', path, value: from }]
    if (field === '$item') {
      const item = before.items[id]
      if (from === null) return [{ type: 'delete', id }]
      return item ? [{ type: 'create', id, item }] : []
    }
    if (field === 'chosen') return []
    if (field === 'branches' && leaf === 'to') {
      const to = typeof from === 'string' && isId(from) ? from : null
      return [{ type: 'connect', fork: id, branch: index === '1' ? 1 : 0, to }]
    }
    return [{ type: 'set', path, value: from }]
  })
}
