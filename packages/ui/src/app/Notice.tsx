// What went wrong, in plain words, with the CLI's hint underneath; and the connection when it drops.
import { parseId, type Json, type Subject } from '@aplat/engine'
import { dismiss, useSync } from '../sync/page.ts'
import type { Refused } from '../sync/store.ts'
import styles from './app.module.css'

const isRecord = (value: Json): value is { readonly [key: string]: Json } =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// The refusal's detail comes from the owner: read what is there, and nothing when it is not.
const field = (detail: Json, key: string): string => {
  const value = isRecord(detail) ? detail[key] : undefined
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

/** A refusal as the user reads it: what happened to their change, naming the box by its text. */
function plain({ error, detail }: Refused, subject: Subject): string {
  const item = field(detail, 'item')
  const id = parseId(item)
  const text = id ? subject.items[id]?.text : undefined
  const name = text ? `“${text}”` : item || 'the subject'
  switch (error) {
    case 'conflict': {
      const who = field(detail, 'actor') === 'user' ? 'Another page' : 'The agent'
      return `${who} changed ${name} (entry ${field(detail, 'v')}) while your change was on its way, so yours was not applied. The canvas now shows the latest version.`
    }
    case 'forbidden':
      return field(detail, 'reason') === 'token'
        ? 'This page is not allowed to change the subject any more.'
        : 'aplat does not allow this change.'
    case 'invalid':
      return field(detail, 'reason') === 'premortem'
        ? `${name} is irreversible: it needs a pre-mortem before it can be decided.`
        : 'aplat refused this change: the subject would not hold together.'
    case 'no-owner':
      return 'aplat stopped serving this subject.'
    default:
      return `aplat refused this change (${error}).`
  }
}

export function Notice() {
  const refusal = useSync((state) => state.refusal)
  const subject = useSync((state) => state.display)
  const link = useSync((state) => state.link)
  return (
    <div className={styles.notices}>
      {link === 'lost' && (
        <p className={styles.notice} role="status">
          The connection to aplat dropped. Retrying; what you decide meanwhile is sent when it is back.
        </p>
      )}
      {refusal && (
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
