// The sheet while boxes are selected, always open in the right column. One box: its state, its text, each field changed
// as the user leaves it; a fork decided, advised and pointed from there; its notes and dangers, read, added from a line
// and deleted; its shape changed. The keyboard's way to do what the canvas does. Several boxes: what acts on them all.
import {
  parseId,
  type BranchIndex,
  type Fork,
  type Id,
  type Item,
  type Json,
  type Op,
  type Path,
  type Subject,
} from '@aplat/engine'
import type { ReactNode } from 'react'
import {
  branchToNew,
  change,
  decide,
  deleteBoxes,
  detach,
  FIELD,
  frameBoxes,
  handTo,
  keepBranch,
  project,
  recommend,
  reopen,
  setIrreversible,
  toFork,
  toOutcome,
  unproject,
  useGestures,
} from '../commands/gestures.ts'
import { freshId } from '../commands/ids.ts'
import { view } from '../commands/view.ts'
import { useSync } from '../sync/page.ts'
import { Framing } from './Framing.tsx'
import styles from './panels.module.css'
import { WORDS } from './words.ts'

const W = WORDS.inspector
const set = (path: Path, value: Json): Op => ({ type: 'set', path, value })

/**
 * A text field that sends its value once the user leaves it, if it changed. Left blank, it clears the field where it
 * may be empty (`clears`) and otherwise shows the kept text again; refused, it shows the kept text again too: the field
 * never shows what the subject does not hold.
 */
function Field({
  label,
  value,
  path,
  long,
  clears,
  id,
}: {
  id?: string
  label: string
  value: string
  path: Path
  long?: boolean
  clears?: boolean
}) {
  const keep = (field: HTMLInputElement | HTMLTextAreaElement) => {
    const next = field.value.trim()
    const back = () => {
      field.value = value
    }
    if (next === value) return
    if (!next && !clears) return back()
    void change([set(path, next || null)]).then((kept) => kept || back())
  }
  const shared = {
    id,
    className: styles.field,
    defaultValue: value,
    onBlur: (event: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => keep(event.currentTarget),
  }
  return (
    <label className={styles.label}>
      {label}
      {long ? <textarea key={value} {...shared} rows={2} /> : <input key={value} {...shared} />}
    </label>
  )
}

/** A choice among a few, one pressed. */
function Segments({
  label,
  options,
}: {
  label: string
  options: { key: string; text: string; hint?: string; on: boolean; pick: () => void; tone?: string; over?: Over }[]
}) {
  const stopped = useSync((state) => state.link === 'stopped')
  return (
    <fieldset className={styles.segments} disabled={stopped}>
      <legend>{label}</legend>
      <div>
        {options.map(({ key, text, hint, on, pick, tone, over }) => (
          <button
            key={key}
            type="button"
            className={on ? tone : undefined}
            aria-pressed={on}
            aria-label={text}
            onClick={pick}
            onPointerEnter={over && (() => project('pointer', over.fork, over.branch))}
            onPointerLeave={over && (() => unproject('pointer'))}
          >
            {text}
            {hint && <small>{hint}</small>}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** The branch a button would decide, projected on the canvas while the pointer is over it. */
type Over = { fork: Id; branch: BranchIndex }

function ForkFields({ id, fork }: { id: Id; fork: Fork }) {
  const display = useSync((state) => state.display)
  const world = fork.decidedBy === 'world'
  const both = ([0, 1] as const).map((branch) => ({
    branch,
    label: fork.branches[branch].label,
    to: fork.branches[branch].to,
  }))
  return (
    <>
      <section className={styles.block}>
        <h2>{W.decidedBy}</h2>
        <Segments
          label={W.decidedBy}
          options={[
            { key: 'user', text: W.user, hint: W.square, on: !world, pick: () => handTo(id, 'user') },
            { key: 'world', text: W.world, hint: W.circle, on: world, pick: () => handTo(id, 'world') },
          ]}
        />
        {world && (
          <>
            <p className={styles.hint}>{W.worldDecides}</p>
            <Field label={W.probe} value={fork.probe ?? ''} path={`${id}.probe`} long clears />
          </>
        )}
      </section>
      {!world && (
        <section className={styles.block}>
          <h2>{W.decide}</h2>
          <Segments
            label={W.decide}
            options={[
              ...both.map(({ branch, label }) => ({
                key: String(branch),
                text: label,
                hint: W.key(branch + 1),
                on: fork.chosen === branch,
                pick: () => decide(id, branch),
                tone: styles.chosen,
                over: { fork: id, branch },
              })),
              {
                key: 'open',
                text: W.open,
                hint: W.key(0),
                on: fork.chosen === null,
                pick: () => reopen(id),
                tone: styles.openTone,
              },
            ]}
          />
          <Segments
            label={W.recommended}
            options={[
              ...both.map(({ branch, label }) => ({
                key: String(branch),
                text: label,
                on: fork.recommended === branch,
                pick: () => fork.recommended !== branch && recommend(id, branch),
              })),
              {
                key: 'none',
                text: W.none,
                on: fork.recommended === null,
                pick: () => fork.recommended !== null && recommend(id, null),
              },
            ]}
          />
        </section>
      )}
      <section className={styles.block}>
        <h2>{W.branches}</h2>
        {both.map(({ branch, label, to }) => {
          const target = to ? display.items[to] : undefined
          return (
            <div key={branch} className={styles.leg}>
              <Field
                label={W.branch(branch)}
                value={label}
                path={branch === 0 ? `${id}.branches.0.label` : `${id}.branches.1.label`}
              />
              <Choose
                label={W.leadsToChoice(branch)}
                value={to}
                options={boxes(display, (one, at) => (one.kind === 'fork' || one.kind === 'outcome') && at !== id)}
                none={W.nowhere}
                pick={(next) => change([{ type: 'connect', fork: id, branch, to: next }])}
              />
              {target && to ? (
                <button type="button" className={styles.goto} onClick={() => view.goTo(to)}>
                  {W.leadsTo(target.text)}
                </button>
              ) : (
                <button type="button" className={styles.goto} onClick={() => branchToNew(id, branch, null)}>
                  {W.fill}
                </button>
              )}
            </div>
          )
        })}
      </section>
      <section className={styles.block}>
        <h2>{W.irreversibleTitle}</h2>
        <label className={styles.toggle}>
          <input
            type="checkbox"
            checked={fork.irreversible}
            onChange={(event) => setIrreversible(id, event.currentTarget.checked)}
          />
          {W.irreversible}
        </label>
        {fork.irreversible && (
          <>
            <Field
              id={FIELD.premortem}
              label={W.premortem}
              value={fork.premortem ?? ''}
              path={`${id}.premortem`}
              long
              clears
            />
            <Field label={W.opposite} value={fork.opposite ?? ''} path={`${id}.opposite`} long clears />
            <Field label={W.tripwire} value={fork.tripwire ?? ''} path={`${id}.tripwire`} long clears />
          </>
        )}
      </section>
    </>
  )
}

/** The boxes of the subject that `keep` lets through, by id and text, for a choice. */
function boxes(subject: Subject, keep: (item: Item, at: Id) => boolean) {
  return Object.entries(subject.items).flatMap(([raw, one]) => {
    const at = parseId(raw)
    return at && keep(one, at) ? [{ at, text: one.text }] : []
  })
}

/** A choice among boxes, or none: the keyboard's way to draw a wire. */
function Choose(props: {
  label: string
  value: Id | null
  options: { at: Id; text: string }[]
  none: string
  pick: (next: Id | null) => void
}) {
  return (
    <label className={styles.label}>
      {props.label}
      <select
        className={styles.field}
        value={props.value ?? ''}
        onChange={(event) => props.pick(parseId(event.currentTarget.value))}
      >
        <option value="">{props.none}</option>
        {props.options.map(({ at, text }) => (
          <option key={at} value={at}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

/** The notes or the dangers on a box, each leading to its box and deleted from here, and a line to add one. */
function Attached({ id, kind }: { id: Id; kind: 'note' | 'danger' }) {
  const display = useSync((state) => state.display)
  const stopped = useSync((state) => state.link === 'stopped')
  const attached = Object.entries(display.items).flatMap(([raw, one]) => {
    const at = parseId(raw)
    return at && one.kind === kind && one.on === id ? [{ at, text: one.text }] : []
  })
  const add = (text: string) =>
    change([{ type: 'create', id: freshId(display, kind), item: { kind, text, on: id, at: null } }])
  return (
    <section className={styles.block} aria-label={W.attached(kind)}>
      <h2>
        {W.attached(kind)} <span className={styles.count}>{attached.length}</span>
      </h2>
      {attached.map(({ at, text }) => (
        <div key={at} className={`${styles.hung} ${kind === 'note' ? styles.noteTint : styles.dangerTint}`}>
          <button type="button" className={styles.hungText} onClick={() => view.goTo(at)}>
            {text || W.blank}
          </button>
          <button type="button" disabled={stopped} aria-label={W.remove(text)} onClick={() => deleteBoxes([at])}>
            ×
          </button>
        </div>
      ))}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const field = event.currentTarget.querySelector('input')
          const text = field?.value.trim() ?? ''
          if (!field || !text) return
          field.value = ''
          void add(text)
        }}
      >
        <input
          className={`${styles.field} ${kind === 'note' ? styles.noteTint : styles.dangerTint}`}
          aria-label={W.add(kind)}
          placeholder={W.addHint(kind)}
          disabled={stopped}
        />
      </form>
    </section>
  )
}

/** Where a fork stands, or whether a box is still in play. */
function State({ id, item }: { id: Id; item: Item }) {
  const rejected = useSync((state) => state.rejected.has(id))
  if (item.kind === 'frame') return null
  const state = rejected
    ? 'rejected'
    : item.kind !== 'fork'
      ? 'live'
      : item.decidedBy === 'world'
        ? 'world'
        : item.chosen === null
          ? 'open'
          : 'decided'
  return <span className={`${styles.state} ${styles[`state-${state}`]}`}>{W.state[state]}</span>
}

/** The branches that lead to an outcome, each leading to its fork. */
function LedBy({ id }: { id: Id }) {
  const display = useSync((state) => state.display)
  const legs = Object.entries(display.items).flatMap(([raw, one]) => {
    const fork = parseId(raw)
    return fork && one.kind === 'fork'
      ? one.branches.flatMap((branch) => (branch.to === id ? [{ fork, text: one.text, label: branch.label }] : []))
      : []
  })
  if (legs.length === 0) return <p className={styles.hint}>{W.noBranch}</p>
  return legs.map(({ fork, text, label }) => (
    <button key={`${fork}-${label}`} type="button" className={styles.goto} onClick={() => view.goTo(fork)}>
      {W.ledBy(text, label)}
    </button>
  ))
}

/** What changes a box's shape, and deletes it. */
function Reshape({ id, item }: { id: Id; item: Item }) {
  const stopped = useSync((state) => state.link === 'stopped')
  const button = (text: string, run: () => void, warn = false): ReactNode => (
    <button key={text} type="button" className={warn ? styles.warn : undefined} disabled={stopped} onClick={run}>
      {text}
    </button>
  )
  return (
    <section className={styles.block}>
      <h2>{W.reshape}</h2>
      <div className={styles.actions}>
        {item.kind === 'fork' && [
          ...([0, 1] as const).map((branch) => (
            <button key={branch} type="button" disabled={stopped} onClick={() => keepBranch(id, branch)}>
              {W.keep(item.branches[branch].label)}
            </button>
          )),
          button(W.toOutcome, () => toOutcome(id)),
        ]}
        {item.kind === 'outcome' && button(W.toFork, () => toFork(id))}
        {(item.kind === 'note' || item.kind === 'danger') && item.on && button(W.detach, () => detach(id))}
        {button(W.delete, () => deleteBoxes([id]), true)}
      </div>
    </section>
  )
}

/** Several boxes selected: what acts on them all. */
function Several({ ids }: { ids: readonly Id[] }) {
  const stopped = useSync((state) => state.link === 'stopped')
  return (
    <aside className={styles.sheet} aria-label={W.title}>
      <section className={styles.block}>
        <h2>
          {W.several} <span className={styles.count}>{ids.length}</span>
        </h2>
        <div className={styles.actions}>
          <button type="button" disabled={stopped} onClick={() => frameBoxes(ids)}>
            {W.frameThem}
          </button>
          <button type="button" className={styles.warn} disabled={stopped} onClick={() => deleteBoxes(ids)}>
            {W.delete}
          </button>
        </div>
      </section>
    </aside>
  )
}

function One({ id, item }: { id: Id; item: Item }) {
  const display = useSync((state) => state.display)
  return (
    <aside className={styles.sheet} aria-label={W.title}>
      <section className={styles.block}>
        <h2>
          {W.kind[item.kind]} <State id={id} item={item} />
        </h2>
        <Field label={W.text} value={item.text} path={`${id}.text`} long={item.kind !== 'frame'} />
        {item.kind === 'outcome' && <LedBy id={id} />}
        {item.kind === 'frame' && <p className={styles.hint}>{W.holds}</p>}
        {(item.kind === 'note' || item.kind === 'danger') && (
          <Choose
            label={W.on}
            value={item.on}
            options={boxes(display, (one, at) => one.kind !== 'frame' && at !== id)}
            none={W.free}
            pick={(next) => change([set(`${id}.on`, next)])}
          />
        )}
      </section>
      {item.kind === 'fork' && <ForkFields id={id} fork={item} />}
      {(item.kind === 'fork' || item.kind === 'outcome') && (
        <>
          <Attached id={id} kind="note" />
          <Attached id={id} kind="danger" />
        </>
      )}
      <Reshape id={id} item={item} />
    </aside>
  )
}

/** The right column: the box selected, the boxes selected, else the subject. */
export function Sheet() {
  const selection = useGestures((state) => state.selection)
  const items = useSync((state) => state.display.items)
  const ids = selection.filter((id) => id in items)
  const [id] = ids
  const item = id ? items[id] : undefined
  if (!id || !item) return <Framing />
  // Keyed by the box: a field half written for one is never shown for another.
  return ids.length > 1 ? <Several ids={ids} /> : <One key={id} id={id} item={item} />
}
