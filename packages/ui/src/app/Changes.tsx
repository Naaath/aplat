// What agents changed since the user's last Done, under the canvas: who, what, on which box and when. A reading
// aid: a row leads to its box, and changes nothing.
import { closes, type AgentChange, type Id, type Subject, type Target } from '@aplat/engine'
import { useState } from 'react'
import { boxName } from '../canvas/words.ts'
import { view } from '../commands/view.ts'
import { useSync } from '../sync/page.ts'
import styles from './app.module.css'
import { quote, TOP, what, WORDS } from './words.ts'

const isTop = (target: Target): target is Exclude<Target, Id> => target in TOP

/** The row's box, by its kind and text; a deleted one by the text it had; the title or a framing field by name. */
function where(change: AgentChange, subject: Subject): string {
  const { target: id } = change
  if (change.what === 'deleted') return quote(change.text)
  if (id === 'title') return `${TOP.title}: ${subject.title}`
  if (id === 'framing.destination') return `${TOP['framing.destination']}: ${subject.framing.destination}`
  if (isTop(id)) return TOP[id]
  const item = subject.items[id]
  return item ? boxName(item) : id
}

const today = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })
const earlier = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const when = (at: Date) => (at.toDateString() === new Date().toDateString() ? today : earlier).format(at)

export function Changes() {
  const changes = useSync((state) => state.changes)
  const handed = useSync((state) => state.log.some(closes))
  const log = useSync((state) => state.log)
  const subject = useSync((state) => state.display)
  const [open, setOpen] = useState(true)
  // Before the first Done the whole subject is the agent's: there is no change to list.
  if (!handed) return null
  const agents = new Set(changes.map((change) => change.actor))
  const who = (actor: AgentChange['actor']) => (agents.size > 1 ? actor.slice('agent:'.length) : WORDS.changes.agent)
  const count = changes.length
  return (
    <section className={styles.changes} aria-labelledby="changes-title">
      <h2 id="changes-title">
        <button type="button" aria-expanded={open} aria-controls="changes-list" onClick={() => setOpen(!open)}>
          {WORDS.changes.title(agents.size > 1)}
          {count > 0 && <span className={styles.count}>{WORDS.changes.count(count)}</span>}
        </button>
      </h2>
      <div id="changes-list" hidden={!open}>
        {count === 0 ? (
          <p className={styles.quiet}>{WORDS.changes.none}</p>
        ) : (
          <ol>
            {changes.map((change) => {
              const at = log.find((entry) => entry.v === change.v)?.at
              const body = (
                <>
                  <span className={styles.box}>
                    {where(change, subject)}
                    <span className="visually-hidden">,</span>
                  </span>
                  <span className={styles.what}>
                    {who(change.actor)} {what(change)}
                    {at && (
                      <>
                        {' '}
                        <span className={styles.when}>
                          · <time dateTime={at}>{when(new Date(at))}</time>
                        </span>
                      </>
                    )}
                  </span>
                </>
              )
              // A box that still exists leads to the canvas; a deleted one, the title and the framing lead nowhere.
              const id = change.target
              return (
                <li key={id}>
                  {change.what !== 'deleted' && !isTop(id) && subject.items[id] ? (
                    <button type="button" onClick={() => view.reach(id)}>
                      {body}
                    </button>
                  ) : (
                    <div className={change.what === 'deleted' ? styles.gone : ''}>{body}</div>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </section>
  )
}
