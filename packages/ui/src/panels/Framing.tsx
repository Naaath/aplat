// The sheet while no box is selected: the subject's title and its terms, its destination, what is given, what is
// excluded and what waits with when to revisit it, each kept as the user leaves it; what acts on the whole subject; and
// what each shape on the canvas means.
import type { Json, Later, Op, Path } from '@aplat/engine'
import { useState, type FocusEvent } from 'react'
import { acceptRecommendations, change, FIELD } from '../commands/gestures.ts'
import { view } from '../commands/view.ts'
import { useSync } from '../sync/page.ts'
import styles from './panels.module.css'
import { WORDS } from './words.ts'

const W = WORDS.framing
const set = (path: Path, value: Json): Op => ({ type: 'set', path, value })
const later = (next: Later[]) => change([set('framing.later', next)])
const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

/** A field kept as the user leaves it, when its value changed. */
function Field({
  label,
  value,
  keep,
  long,
  id,
}: {
  id?: string
  label: string
  value: string
  keep: (next: string) => void
  long?: boolean
}) {
  const shared = {
    id,
    className: styles.field,
    defaultValue: value,
    onBlur: (event: { currentTarget: { value: string } }) =>
      event.currentTarget.value !== value && keep(event.currentTarget.value),
  }
  return (
    <label className={styles.label}>
      {label}
      {long ? <textarea key={value} {...shared} rows={2} /> : <input key={value} {...shared} />}
    </label>
  )
}

/**
 * What waits, each line kept as the user leaves it, and the line being added: empty, its hints saying what to write,
 * kept as one entry once the user leaves it with its text written. Until then nothing of it enters the subject, and it
 * stays put, so nothing under it moves as the focus leaves it.
 */
function Waiting() {
  const framing = useSync((state) => state.display.framing)
  const [adding, setAdding] = useState(false)
  const left = (event: FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    const [text, revisitWhen = ''] = [...event.currentTarget.querySelectorAll('input')].map((one) => one.value.trim())
    if (!text) return
    setAdding(false)
    void later([...framing.later, { text, revisitWhen }])
  }
  return (
    <section className={styles.attached} aria-label={W.later}>
      <h3>{W.later}</h3>
      {framing.later.map((one, index) => (
        <div key={`${one.text}-${one.revisitWhen}`} className={styles.leg}>
          <Field
            label={W.waits}
            value={one.text}
            keep={(next) =>
              later(
                next.trim()
                  ? framing.later.with(index, { ...one, text: next.trim() })
                  : framing.later.toSpliced(index, 1),
              )
            }
          />
          <Field
            label={W.revisit}
            value={one.revisitWhen}
            keep={(next) => later(framing.later.with(index, { ...one, revisitWhen: next.trim() }))}
          />
        </div>
      ))}
      {adding && (
        <div className={styles.leg} onBlur={left}>
          <label className={styles.label}>
            {W.waits}
            <input className={styles.field} placeholder={W.newLater} autoFocus />
          </label>
          <label className={styles.label}>
            {W.revisit}
            <input className={styles.field} placeholder={W.newRevisit} />
          </label>
        </div>
      )}
      <button type="button" className={styles.add} onClick={() => setAdding(true)}>
        {W.addLater}
      </button>
    </section>
  )
}

/** The canvas's shapes and what each means. */
function Legend() {
  return (
    <section className={styles.block}>
      <h2>{W.legend}</h2>
      <dl className={styles.legend}>
        {W.shapes.map(([shape, meaning]) => (
          <div key={shape}>
            <dt className={`${styles.glyph} ${SHAPE[shape]}`} aria-hidden="true" />
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const SHAPE: Record<(typeof W.shapes)[number][0], string> = {
  open: styles.fork ?? '',
  decided: `${styles.fork} ${styles.decided}`,
  world: `${styles.fork} ${styles.world}`,
  outcome: styles.outcome ?? '',
  note: styles.note ?? '',
  danger: styles.danger ?? '',
  frame: styles.frame ?? '',
  recommended: styles.advised ?? '',
  irreversible: styles.final ?? '',
}

export function Framing() {
  const stopped = useSync((state) => state.link === 'stopped')
  const title = useSync((state) => state.display.title)
  const framing = useSync((state) => state.display.framing)
  return (
    <aside className={styles.sheet} aria-label={W.title}>
      <section className={styles.block}>
        <h2>{W.subject}</h2>
        <Field label={W.name} value={title} keep={(next) => next.trim() && change([set('title', next.trim())])} />
      </section>
      <section className={styles.block}>
        <h2>{W.title}</h2>
        <Field
          id={FIELD.destination}
          label={W.destination}
          value={framing.destination}
          keep={(next) => change([set('framing.destination', next.trim())])}
          long
        />
        <Field
          label={W.given}
          value={framing.given.join('\n')}
          keep={(next) => change([set('framing.given', lines(next))])}
          long
        />
        <Field
          label={W.excluded}
          value={framing.excluded.join('\n')}
          keep={(next) => change([set('framing.excluded', lines(next))])}
          long
        />
        <Waiting />
      </section>
      <section className={styles.block}>
        <h2>{W.whole}</h2>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} disabled={stopped} onClick={acceptRecommendations}>
            {W.accept}
          </button>
          <button type="button" disabled={stopped} onClick={view.tidy}>
            {W.tidy}
          </button>
        </div>
      </section>
      <Legend />
    </aside>
  )
}
