// The verdict, once every live fork the user decides is decided: what it leaves, what the world will decide, the
// irreversible decisions and their pre-mortems, the dangers still in play, what waits.
import { hasPremortem, verdict, type Id, type Subject, type Verdict as Found } from '@aplat/engine'
import { useMemo, useState } from 'react'
import { useSync } from '../sync/page.ts'
import styles from './canvas.module.css'
import { takeBack, useGestures } from '../commands/gestures.ts'
import { view } from '../commands/view.ts'
import { WORDS } from './words.ts'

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

/**
 * Copies the verdict as it reads, without its buttons, to paste into a note or a message; says so, or that the
 * browser refused and the text is selected to copy by hand.
 */
async function copy(section: Element | null) {
  const lines = [...(section?.querySelectorAll('h2, p, li') ?? [])].map((one) =>
    one.tagName === 'LI' ? `- ${one.textContent ?? ''}` : (one.textContent ?? ''),
  )
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    useGestures.setState({ said: WORDS.verdict.copied })
  } catch {
    if (section) getSelection()?.selectAllChildren(section)
    useGestures.setState({ said: WORDS.verdict.selected })
  }
}

function Panel({ found, display, close }: { found: Found; display: Subject; close: () => void }) {
  const text = (id: Id) => textOf(display, id)
  const irreversible = found.decided.flatMap((id) => {
    const fork = display.items[id]
    return fork?.kind === 'fork' && fork.irreversible && fork.chosen !== null ? [{ id, fork, chosen: fork.chosen }] : []
  })
  const { later } = display.framing
  const [only, ...others] = found.outcomes
  return (
    <section className={styles.verdict} aria-labelledby="verdict-title">
      <h2 id="verdict-title">{WORDS.verdict.title}</h2>
      {only && others.length === 0 ? (
        <p>
          {WORDS.verdict.outcome}
          <strong>{text(only)}</strong>
        </p>
      ) : (
        <>
          <p>{WORDS.verdict.possible(found.outcomes.length, found.world.map(text))}</p>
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
          <p>{WORDS.verdict.irreversible}</p>
          <ul>
            {irreversible.map(({ id, fork, chosen }) => (
              <li key={id}>
                {fork.text} <strong>{fork.branches[chosen].label}</strong> ·{' '}
                {hasPremortem(fork)
                  ? WORDS.verdict.premortem((fork.premortem ?? '').trim())
                  : WORDS.verdict.noPremortem}
              </li>
            ))}
          </ul>
        </>
      )}
      {found.dangers.length > 0 && (
        <>
          <p>{WORDS.verdict.dangers(found.dangers.length)}</p>
          <ul>
            {found.dangers.map((id) => {
              const danger = display.items[id]
              const on = danger?.kind === 'danger' && danger.on !== null ? display.items[danger.on] : undefined
              return (
                <li key={id}>
                  {text(id)}
                  {on && WORDS.verdict.on(on.text)}
                </li>
              )
            })}
          </ul>
        </>
      )}
      {later.length > 0 && (
        <>
          <p>{WORDS.verdict.waits}</p>
          <ul>
            {later.map((one) => (
              <li key={one.text}>{WORDS.verdict.later(one.text, one.revisitWhen)}</li>
            ))}
          </ul>
        </>
      )}
      <div className={styles.verdictActions}>
        <button type="button" onClick={(event) => void copy(event.currentTarget.closest('section'))}>
          {WORDS.verdict.copy}
        </button>
        <button type="button" onClick={() => void takeBack('undo').then(view.show)}>
          {WORDS.verdict.reopenLast}
        </button>
        <button type="button" aria-label={WORDS.verdict.closeVerdict} onClick={close}>
          {WORDS.verdict.close}
        </button>
      </div>
    </section>
  )
}
