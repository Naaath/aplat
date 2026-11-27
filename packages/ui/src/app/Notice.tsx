// What went wrong, in plain words, with the CLI's hint underneath; the connection when it drops; and the page
// stopped for good, with what it could not save, above the canvas so it hides no box.
import type { Subject } from '@aplat/engine'
import { gesture, nameOf } from '../commands/gestures.ts'
import { dismiss, useSync } from '../sync/page.ts'
import { field, type Refused } from '../sync/store.ts'
import styles from './app.module.css'
import { WORDS } from './words.ts'

/** The CLI's hint speaks in ids, for the agent: the page names each box by its text. */
const named = (hint: string, subject: Subject) => hint.replaceAll(/\b[a-z]+\d+\b/g, (id) => nameOf(subject, id, id))

/** A refusal as the user reads it: what happened to their change, naming the box by its text. */
function plain({ error, detail }: Refused, subject: Subject): string {
  const name = nameOf(subject, field(detail, 'item'), WORDS.notice.subject)
  switch (error) {
    case 'conflict':
      return WORDS.notice.conflict(field(detail, 'actor') === 'user', name, field(detail, 'v'))
    case 'forbidden':
      return WORDS.notice.forbidden
    case 'invalid': {
      const reason = field(detail, 'reason')
      if (reason === 'unchanged') return WORDS.notice.unchanged
      if (reason === 'premortem') return WORDS.notice.premortem(name)
      if (reason === 'no-cycle') return WORDS.notice.loop(name)
      return WORDS.notice.broken
    }
    default:
      return WORDS.notice.refused(error)
  }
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
        <strong>{WORDS.stopped.title}</strong>
        {WORDS.stopped.run}
        <code>{WORDS.stopped.command(slug)}</code>
        {slug ? '' : WORDS.stopped.unnamed}
        {WORDS.stopped.after}
      </p>
      {unsaved.length > 0 ? (
        <>
          <p>{WORDS.stopped.unsaved}</p>
          <ul>
            {unsaved.map(({ key, ops }) => (
              <li key={key}>{gesture(ops, subject)}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>{WORDS.stopped.saved}</p>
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
          {link === 'lost' ? WORDS.notice.lost : WORDS.notice.silent}
          {WORDS.notice.retrying}
          {waiting > 0 && WORDS.notice.waiting(waiting)}
        </p>
      )}
      {refusal && link !== 'stopped' && (
        <div className={`${styles.notice} ${styles.refused}`} role="alert">
          <p>{plain(refusal, subject)}</p>
          <p className={styles.hint}>{named(refusal.hint, subject)}</p>
          <button type="button" onClick={dismiss}>
            {WORDS.notice.dismiss}
          </button>
        </div>
      )}
    </div>
  )
}
