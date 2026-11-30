// Every box of the subject as a list: its frames, the tree from the top with each box's notes and dangers under it,
// and the notes and dangers on nothing. A row brings its box to the middle of the canvas.
import { parseId, top, type Id, type Item, type Subject } from '@aplat/engine'
import { useGestures } from '../commands/gestures.ts'
import { view } from '../commands/view.ts'
import { useSync } from '../sync/page.ts'
import styles from './panels.module.css'
import { WORDS } from './words.ts'

const W = WORDS.layers

type Row = { key: string; id: Id; depth: number; label: string; again: boolean }
type Gap = { key: string; depth: number; label: string }

const glyph = (item: Item) =>
  [
    styles.glyph,
    styles[item.kind],
    item.kind === 'fork' && item.decidedBy === 'world' ? styles.world : '',
    item.kind === 'fork' && item.decidedBy === 'user' && item.chosen !== null ? styles.decided : '',
  ].join(' ')

/** The subject's ids of some kinds. */
const ids = (subject: Subject, keep: (item: Item) => boolean): Id[] =>
  Object.entries(subject.items).flatMap(([raw, item]) => {
    const id = parseId(raw)
    return id && keep(item) ? [id] : []
  })

const note = (item: Item) => item.kind === 'note' || item.kind === 'danger'

/** The tree from the top, a box met a second time not walked again, a branch leading nowhere a row of its own. */
function walk(subject: Subject): (Row | Gap)[] {
  const rows: (Row | Gap)[] = []
  const seen = new Set<Id>()
  const visit = (id: Id, depth: number, label: string, path: string) => {
    const item = subject.items[id]
    if (!item) return
    const key = `${path}/${id}`
    rows.push({ key, id, depth, label, again: seen.has(id) })
    if (seen.has(id)) return
    seen.add(id)
    for (const on of ids(subject, (one) => note(one) && 'on' in one && one.on === id))
      rows.push({ key: `${key}/${on}`, id: on, depth: depth + 1, label: '', again: false })
    if (item.kind !== 'fork') return
    for (const [index, branch] of item.branches.entries()) {
      if (branch.to) visit(branch.to, depth + 1, branch.label, `${key}/${index}`)
      else rows.push({ key: `${key}/${index}`, depth: depth + 1, label: branch.label })
    }
  }
  top(subject).forEach((id) => visit(id, 0, '', ''))
  return rows
}

function Box({
  id,
  depth = 0,
  label = '',
  again = false,
}: {
  id: Id
  depth?: number
  label?: string
  again?: boolean
}) {
  const item = useSync((state) => state.display.items[id])
  const rejected = useSync((state) => state.rejected.has(id))
  const selected = useGestures((state) => state.selection.includes(id))
  if (!item) return null
  return (
    <li>
      <button
        type="button"
        className={`${styles.layer} ${selected ? styles.picked : ''} ${rejected ? styles.off : ''}`}
        style={{ paddingLeft: 6 + depth * 14 }}
        aria-current={selected || undefined}
        title={item.text}
        onClick={() => view.goTo(id)}
      >
        {label && <span className={styles.by}>{label} ›</span>}
        <span className={glyph(item)} aria-hidden="true" />
        <span className={styles.name}>
          {item.text || W.blank}
          {again && ' ↺'}
        </span>
      </button>
    </li>
  )
}

function List({ title, rows }: { title: string; rows: Id[] }) {
  if (rows.length === 0) return null
  return (
    <>
      <h3>{title}</h3>
      <ul className={styles.layers}>
        {rows.map((id) => (
          <Box key={id} id={id} />
        ))}
      </ul>
    </>
  )
}

export function Layers() {
  const display = useSync((state) => state.display)
  return (
    <nav aria-label={WORDS.left.layers}>
      <List title={W.frames} rows={ids(display, (item) => item.kind === 'frame')} />
      <h3>{W.tree}</h3>
      <ul className={styles.layers}>
        {walk(display).map((row) =>
          'id' in row ? (
            <Box key={row.key} id={row.id} depth={row.depth} label={row.label} again={row.again} />
          ) : (
            <li key={row.key} className={styles.layer} style={{ paddingLeft: 6 + row.depth * 14 }}>
              <span className={styles.by}>{row.label} ›</span>
              <span className={styles.quiet}>{W.nowhere}</span>
            </li>
          ),
        )}
      </ul>
      <List title={W.free} rows={ids(display, (item) => note(item) && 'on' in item && item.on === null)} />
    </nav>
  )
}
