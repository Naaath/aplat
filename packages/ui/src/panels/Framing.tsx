// The framing sheet, opened from the top bar: the subject's title and its terms, its destination, what is given, what
// is excluded and what waits with when to revisit it, each kept as the user leaves it.
import type { Json, Later, Op, Path } from '@aplat/engine'
import { change, useGestures } from '../commands/gestures.ts'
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
}: {
  label: string
  value: string
  keep: (next: string) => void
  long?: boolean
}) {
  const shared = {
    className: styles.field,
    defaultValue: value,
    onBlur: (event: { currentTarget: { value: string } }) =>
      event.currentTarget.value !== value && keep(event.currentTarget.value),
  }
  return (
    <label className={styles.label}>
      {label}
      {long ? <textarea key={value} {...shared} rows={3} /> : <input key={value} {...shared} />}
    </label>
  )
}

export function Framing() {
  const open = useGestures((state) => state.framing)
  const title = useSync((state) => state.display.title)
  const framing = useSync((state) => state.display.framing)
  if (!open) return null
  return (
    <aside className={styles.inspector} aria-label={W.title}>
      <h2>{W.title}</h2>
      <Field label={W.subject} value={title} keep={(next) => next.trim() && change([set('title', next.trim())])} />
      <Field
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
        <button
          type="button"
          className={styles.add}
          onClick={() => later([...framing.later, { text: W.newLater, revisitWhen: W.newRevisit }])}
        >
          {W.addLater}
        </button>
      </section>
      <button type="button" className={styles.close} onClick={() => useGestures.setState({ framing: false })}>
        {W.close}
      </button>
    </aside>
  )
}
