// The inspector over the canvas's right side while a box is selected: its fields, each changed as the user leaves it. A fork's question,
// who decides it, its recommendation, its branch labels and where they lead, whether it is irreversible and its
// pre-mortem; any box's notes and dangers, one added from a line. The keyboard's way to edit what the canvas draws.
import { parseId, type BranchIndex, type Fork, type Id, type Item, type Json, type Op, type Path } from '@aplat/engine'
import { change, createBox, useGestures } from '../commands/gestures.ts'
import { view } from '../commands/view.ts'
import { useSync } from '../sync/page.ts'
import styles from './panels.module.css'
import { WORDS } from './words.ts'

const W = WORDS.inspector
const set = (path: Path, value: Json): Op => ({ type: 'set', path, value })

/** A text field that sends its value once the user leaves it, if it changed and is not blank. */
function Field({ label, value, path, long }: { label: string; value: string; path: Path; long?: boolean }) {
  const keep = (next: string) => {
    if (next.trim() && next.trim() !== value) change([set(path, next.trim())])
  }
  const shared = {
    className: styles.field,
    defaultValue: value,
    onBlur: (event: { currentTarget: { value: string } }) => keep(event.currentTarget.value),
  }
  return (
    <label className={styles.label}>
      {label}
      {long ? <textarea key={value} {...shared} rows={3} /> : <input key={value} {...shared} />}
    </label>
  )
}

function ForkFields({ id, fork }: { id: Id; fork: Fork }) {
  const display = useSync((state) => state.display)
  const world = fork.decidedBy === 'world'
  const toWorld = (next: boolean): Op[] =>
    next
      ? [
          ...(fork.chosen === null ? [] : [{ type: 'reopen', fork: id } as const]),
          set(`${id}.recommended`, null),
          set(`${id}.decidedBy`, 'world'),
        ]
      : [set(`${id}.decidedBy`, 'user')]
  return (
    <>
      <fieldset className={styles.choices}>
        <legend>{W.decidedBy}</legend>
        <button type="button" aria-pressed={!world} onClick={() => world && change(toWorld(false))}>
          {W.user}
        </button>
        <button type="button" aria-pressed={world} onClick={() => !world && change(toWorld(true))}>
          {W.world}
        </button>
      </fieldset>
      {!world && (
        <fieldset className={styles.choices}>
          <legend>{W.recommended}</legend>
          {([0, 1, null] as const).map((one: BranchIndex | null) => (
            <button
              key={String(one)}
              type="button"
              aria-pressed={fork.recommended === one}
              onClick={() => fork.recommended !== one && change([set(`${id}.recommended`, one)])}
            >
              {one === null ? W.none : fork.branches[one].label}
            </button>
          ))}
        </fieldset>
      )}
      {fork.branches.map((branch, index) => {
        const to = branch.to ? display.items[branch.to] : undefined
        return (
          <div key={index === 0 ? 'b0' : 'b1'} className={styles.leg}>
            <Field
              label={W.branch(index)}
              value={branch.label}
              path={index === 0 ? `${id}.branches.0.label` : `${id}.branches.1.label`}
            />
            {to && branch.to ? (
              <button type="button" className={styles.goto} onClick={() => branch.to && view.reach(branch.to)}>
                {W.leadsTo(to.text)}
              </button>
            ) : (
              <span className={styles.quiet}>{W.nowhere}</span>
            )}
          </div>
        )
      })}
      <label className={styles.toggle}>
        <input
          type="checkbox"
          checked={fork.irreversible}
          onChange={(event) => change([set(`${id}.irreversible`, event.currentTarget.checked)])}
        />
        {W.irreversible}
      </label>
      {fork.irreversible && <Field label={W.premortem} value={fork.premortem ?? ''} path={`${id}.premortem`} long />}
    </>
  )
}

/** The notes and dangers on a box, each leading to its box, and a line to add one. */
function Attached({ id, kind }: { id: Id; kind: 'note' | 'danger' }) {
  const display = useSync((state) => state.display)
  const attached = Object.entries(display.items).flatMap(([raw, one]) => {
    const at = parseId(raw)
    return at && one.kind === kind && one.on === id ? [{ at, text: one.text }] : []
  })
  return (
    <section className={styles.attached} aria-label={W.attached(kind)}>
      <h3>{W.attached(kind)}</h3>
      {attached.map(({ at, text }) => (
        <button key={at} type="button" className={styles.goto} onClick={() => view.reach(at)}>
          {text}
        </button>
      ))}
      <button type="button" className={styles.add} onClick={() => createBox(kind, id, null)}>
        {W.add(kind)}
      </button>
    </section>
  )
}

export function Inspector() {
  const display = useSync((state) => state.display)
  const id = useGestures((state) => (state.framing ? null : state.selected))
  const item: Item | undefined = id ? display.items[id] : undefined
  if (!id || !item) return null
  return (
    <aside className={styles.inspector} aria-label={W.title}>
      <h2>{W.kind[item.kind]}</h2>
      <Field label={W.text} value={item.text} path={`${id}.text`} long />
      {item.kind === 'fork' && <ForkFields id={id} fork={item} />}
      {(item.kind === 'fork' || item.kind === 'outcome') && (
        <>
          <Attached id={id} kind="note" />
          <Attached id={id} kind="danger" />
        </>
      )}
    </aside>
  )
}
