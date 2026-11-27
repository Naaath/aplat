// What agents changed since the user's last Done, under the canvas: who, what, on which box and when. A reading
// aid: a row leads to its box, and changes nothing.
import { closes, type AgentChange, type Id, type Subject, type Target } from '@aplat/engine'
import { useState } from 'react'
import { boxName } from '../canvas/words.ts'
import { reach } from '../commands/view.ts'
import { useSync } from '../sync/page.ts'
import styles from './app.module.css'

type Field = Extract<AgentChange, { what: 'changed' }>['fields'][number]

// An agent that deletes a box and creates it again under the same id replaced it: `what` says so.
const FIELD: Record<Exclude<Field, '$item'>, string> = {
  kind: 'the kind',
  text: 'the text',
  decidedBy: 'who decides',
  irreversible: 'whether it is irreversible',
  premortem: 'the pre-mortem',
  recommended: 'the recommendation',
  chosen: 'the decision',
  'branches.0.label': 'a branch label',
  'branches.1.label': 'a branch label',
  'branches.0.to': 'where a branch leads',
  'branches.1.to': 'where a branch leads',
  on: 'what it is attached to',
  at: 'its place',
  size: 'its size',
}

const TOP: Record<Exclude<Target, Id>, string> = {
  title: 'Title',
  'framing.destination': 'Destination',
  'framing.given': 'What is given',
  'framing.excluded': 'What is excluded',
  'framing.later': 'What waits',
}

const isTop = (target: Target): target is Exclude<Target, Id> => target in TOP

const listed = (words: string[]) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`

function what(change: AgentChange): string {
  if (change.what !== 'changed') return change.what
  if (change.fields.includes('$item')) return 'replaced it'
  const fields = listed([...new Set(change.fields.flatMap((field) => (field === '$item' ? [] : [FIELD[field]])))])
  return fields ? `changed ${fields}` : 'changed it'
}

/** The row's box, by its kind and text; a deleted one by the text it had; the title or a framing field by name. */
function where(change: AgentChange, subject: Subject): string {
  const { target: id } = change
  if (change.what === 'deleted') return `“${change.text}”`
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
  const who = (actor: AgentChange['actor']) => (agents.size > 1 ? actor.slice('agent:'.length) : 'The agent')
  const count = changes.length
  return (
    <section className={styles.changes} aria-labelledby="changes-title">
      <h2 id="changes-title">
        <button type="button" aria-expanded={open} aria-controls="changes-list" onClick={() => setOpen(!open)}>
          Changed by {agents.size > 1 ? 'agents' : 'the agent'} since your last Done
          {count > 0 && <span className={styles.count}>{count === 1 ? '1 change' : `${count} changes`}</span>}
        </button>
      </h2>
      <div id="changes-list" hidden={!open}>
        {count === 0 ? (
          <p className={styles.quiet}>The agent has changed nothing since your last Done.</p>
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
                    <button type="button" onClick={() => reach(id)}>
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
