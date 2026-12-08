// The report so far: what is decided, what is left open, the dangers still in play, the outcomes still possible, what
// waits. The verdict says it once everything is decided; this tab says it at any time.
import { hasPremortem, parseId, type Fork, type Id, type Subject } from '@aplat/engine'
import { useSync } from '../sync/page.ts'
import styles from './panels.module.css'
import { WORDS } from './words.ts'

const W = WORDS.report

const entries = (subject: Subject) =>
  Object.entries(subject.items).flatMap(([raw, item]) => {
    const id = parseId(raw)
    return id ? [{ id, item }] : []
  })

/** The live forks the user decides, from the left. */
const mine = (subject: Subject, live: ReadonlySet<Id>): { id: Id; fork: Fork }[] =>
  entries(subject)
    .flatMap(({ id, item }) =>
      item.kind === 'fork' && item.decidedBy === 'user' && live.has(id) ? [{ id, fork: item }] : [],
    )
    .toSorted((a, b) => (a.fork.at?.x ?? 0) - (b.fork.at?.x ?? 0))

export function Report() {
  const display = useSync((state) => state.display)
  const live = useSync((state) => state.live)
  const rejected = useSync((state) => state.rejected)
  const reached = useSync((state) => state.reached)
  const forks = mine(display, live)
  const open = forks.filter(({ fork }) => fork.chosen === null)
  const decided = forks.flatMap(({ id, fork }) => (fork.chosen === null ? [] : [{ id, fork, chosen: fork.chosen }]))
  const dangers = entries(display).filter(({ id, item }) => item.kind === 'danger' && !rejected.has(id))
  const outcomes = entries(display).filter(({ id, item }) => item.kind === 'outcome' && live.has(id))
  const only = reached ? display.items[reached] : undefined
  return (
    <section className={styles.report} aria-label={WORDS.left.report}>
      <h3>{W.decided}</h3>
      {decided.length === 0 ? (
        <p>{W.nothingYet}</p>
      ) : (
        <ol>
          {decided.map(({ id, fork, chosen }) => (
            <li key={id}>
              {fork.text} <strong>{fork.branches[chosen].label}</strong>
              {fork.irreversible && (
                <small>
                  {W.irreversible(
                    hasPremortem(fork) ? (fork.premortem ?? '').trim() : '',
                    (fork.tripwire ?? '').trim(),
                  )}
                </small>
              )}
            </li>
          ))}
        </ol>
      )}
      <h3>{W.open}</h3>
      {open.length === 0 ? (
        <p>{W.nothingLeft}</p>
      ) : (
        <ol>
          {open.map(({ id, fork }) => (
            <li key={id}>
              {fork.text}
              <small>{W.advice(fork.recommended === null ? '' : fork.branches[fork.recommended].label)}</small>
            </li>
          ))}
        </ol>
      )}
      <h3>{W.dangers}</h3>
      {dangers.length === 0 ? (
        <p>{W.noDanger}</p>
      ) : (
        <ol>
          {dangers.map(({ id, item }) => (
            <li key={id}>{item.text}</li>
          ))}
        </ol>
      )}
      <h3>{W.outcome}</h3>
      {only ? <p className={styles.reached}>▷ {only.text}</p> : <p>{W.possible(outcomes.length)}</p>}
      <h3>{W.later}</h3>
      {display.framing.later.length === 0 ? (
        <p>{W.noLater}</p>
      ) : (
        <ul>
          {display.framing.later.map((one) => (
            <li key={`${one.text}-${one.revisitWhen}`}>
              {one.text}
              {one.revisitWhen && <small>{W.revisit(one.revisitWhen)}</small>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
