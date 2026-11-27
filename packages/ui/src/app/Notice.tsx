// What went wrong, in plain words, with the CLI's hint underneath; the connection when it drops; and the page
// stopped for good, with what it could not save, above the canvas so it hides no box.
import { parseId, type Id, type Op, type Subject } from '@aplat/engine'
import { dismiss, useSync } from '../sync/page.ts'
import { field, type Refused } from '../sync/store.ts'
import styles from './app.module.css'

const nameOf = (subject: Subject, raw: string, otherwise: string) => {
  const id = parseId(raw)
  const text = id ? subject.items[id]?.text : undefined
  return text ? `“${text}”` : raw || otherwise
}

/** A refusal as the user reads it: what happened to their change, naming the box by its text. */
function plain({ error, detail }: Refused, subject: Subject): string {
  const name = nameOf(subject, field(detail, 'item'), 'the subject')
  switch (error) {
    case 'conflict': {
      const who = field(detail, 'actor') === 'user' ? 'Another page' : 'The agent'
      return `${who} changed ${name} (entry ${field(detail, 'v')}) while your change was on its way, so yours was not applied. The canvas now shows the latest version.`
    }
    case 'forbidden':
      return 'aplat does not allow this change.'
    case 'invalid': {
      const reason = field(detail, 'reason')
      if (reason === 'unchanged') return 'Nothing changed: the subject already holds this.'
      if (reason === 'premortem') return `${name} is irreversible: it needs a pre-mortem before it can be decided.`
      return 'aplat refused this change: the subject would not hold together.'
    }
    default:
      return `aplat refused this change (${error}).`
  }
}

/** A gesture the owner never confirmed, as the user made it. */
function gesture(ops: Op[], subject: Subject): string {
  const [op] = ops
  const name = (id: Id) => nameOf(subject, id, id)
  if (op?.type === 'decide') {
    const fork = subject.items[op.fork]
    const label = fork?.kind === 'fork' ? `“${fork.branches[op.branch].label}”` : `branch ${op.branch + 1}`
    return `Decide ${label} on ${name(op.fork)}`
  }
  if (op?.type === 'reopen') return `Reopen ${name(op.fork)}`
  if (op?.type === 'done') return 'Done: send this round to the agent'
  if (op?.type === 'set' && op.path.endsWith('.at'))
    return `Move ${nameOf(subject, op.path.split('.')[0] ?? '', 'a box')}`
  return 'A change to the subject'
}

/**
 * The page reaches no owner any more: say how to get back, and what was not saved. A reload the owner refused never
 * learned the slug, so the command then names what it takes.
 */
export function Stopped() {
  const unsaved = useSync((state) => state.unsaved)
  const subject = useSync((state) => state.display)
  const slug = useSync((state) => state.slug)
  return (
    <div className={styles.stopped} role="alert">
      <p>
        <strong>aplat stopped or restarted.</strong> Run <code>{slug ? `aplat open ${slug}` : 'aplat open'}</code>
        {slug ? '' : ' with the name of this subject'} again and open the new URL it prints. This page can no longer
        change the subject.
      </p>
      {unsaved.length > 0 ? (
        <>
          <p>Not saved:</p>
          <ul>
            {unsaved.map(({ key, ops }) => (
              <li key={key}>{gesture(ops, subject)}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>Everything you did on this page was saved.</p>
      )}
    </div>
  )
}

export function Notice() {
  const refusal = useSync((state) => state.refusal)
  const subject = useSync((state) => state.display)
  const link = useSync((state) => state.link)
  const retrying = useSync((state) => state.retrying)
  const waiting = useSync((state) => state.pending.filter((one) => one.v === null).length)
  return (
    <div className={styles.notices}>
      {(link === 'lost' || (retrying && link !== 'stopped')) && (
        <p className={styles.notice} role="status">
          {link === 'lost' ? 'The connection to aplat dropped.' : 'aplat is not answering.'} Trying again…
          {waiting > 0 && ` ${waiting === 1 ? 'One change waits' : `${waiting} changes wait`} to be sent.`}
        </p>
      )}
      {refusal && link !== 'stopped' && (
        <div className={`${styles.notice} ${styles.refused}`} role="alert">
          <p>{plain(refusal, subject)}</p>
          <p className={styles.hint}>{refusal.hint}</p>
          <button type="button" onClick={dismiss}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}
