// The verdict, once every live fork the user decides is decided: what it leaves, what the world will decide, the
// irreversible decisions and their pre-mortems, the dangers still in play, what waits.
import { hasPremortem, verdict, type Id, type Subject, type Verdict as Found } from '@aplat/engine'
import { useMemo, useState } from 'react'
import { useSync } from '../sync/page.ts'
import styles from './canvas.module.css'
import { plural } from '../commands/gestures.ts'

export function Verdict() {
  const display = useSync((state) => state.display)
  const found = useMemo(() => verdict(display), [display])
  // Closed, it stays hidden until the verdict says something else; a verdict that comes back after a reopen shows.
  const said = found ? JSON.stringify(found) : null
  const [closed, setClosed] = useState<string | null>(null)
  if (said === null && closed !== null) setClosed(null)
  if (!found || said === closed) return null
  return <Panel found={found} display={display} close={() => setClosed(said)} />
}

const textOf = (subject: Subject, id: Id) => subject.items[id]?.text ?? ''

function Panel({ found, display, close }: { found: Found; display: Subject; close: () => void }) {
  const text = (id: Id) => textOf(display, id)
  const quoted = (ids: Id[]) => ids.map((id) => `“${text(id)}”`).join(', ')
  const irreversible = found.decided.flatMap((id) => {
    const fork = display.items[id]
    return fork?.kind === 'fork' && fork.irreversible && fork.chosen !== null ? [{ id, fork, chosen: fork.chosen }] : []
  })
  const { later } = display.framing
  const [only, ...others] = found.outcomes
  return (
    <section className={styles.verdict} aria-labelledby="verdict-title">
      <h2 id="verdict-title">Everything is decided</h2>
      {only && others.length === 0 ? (
        <p>
          Outcome: <strong>{text(only)}</strong>
        </p>
      ) : (
        <>
          <p>
            {plural(found.outcomes.length, 'outcome')} still possible
            {found.world.length > 0 && `, as the world decides ${quoted(found.world)}`}:
          </p>
          <ul>
            {found.outcomes.map((id) => (
              <li key={id}>
                <strong>{text(id)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      {irreversible.length > 0 && (
        <>
          <p>Irreversible:</p>
          <ul>
            {irreversible.map(({ id, fork, chosen }) => (
              <li key={id}>
                {fork.text} <strong>{fork.branches[chosen].label}</strong> ·{' '}
                {hasPremortem(fork) ? `Pre-mortem: ${(fork.premortem ?? '').trim()}` : 'No pre-mortem'}
              </li>
            ))}
          </ul>
        </>
      )}
      {found.dangers.length > 0 && (
        <>
          <p>{plural(found.dangers.length, 'danger')} still in play:</p>
          <ul>
            {found.dangers.map((id) => {
              const danger = display.items[id]
              const on = danger?.kind === 'danger' && danger.on !== null ? display.items[danger.on] : undefined
              return (
                <li key={id}>
                  {text(id)}
                  {on && `, on “${on.text}”`}
                </li>
              )
            })}
          </ul>
        </>
      )}
      {later.length > 0 && (
        <>
          <p>What waits:</p>
          <ul>
            {later.map((one) => (
              <li key={one.text}>
                {one.text}: revisit when {one.revisitWhen}
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" aria-label="Close the verdict" onClick={close}>
        Close
      </button>
    </section>
  )
}
