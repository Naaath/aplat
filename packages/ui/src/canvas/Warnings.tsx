import type { Item, Warning } from '@aplat/engine'
import { useId } from 'react'
import { counted, say } from './boxes.ts'
import styles from './boxes.module.css'

/** A box's warnings: a count on its border, whose words show on hover or focus. */
export function Warnings({ item, warnings }: { item: Item; warnings: readonly Warning[] }) {
  const id = useId()
  if (warnings.length === 0) return null
  return (
    <div className={`${styles.warned} nodrag nopan`}>
      <button type="button" className={styles.marker} aria-label={counted(warnings)} aria-describedby={id}>
        <span>! {warnings.length}</span>
      </button>
      <ul id={id} role="tooltip" className={styles.warnings}>
        {warnings.map((warning) => (
          <li key={`${warning.warning}${warning.branch}`}>{say(warning, item)}</li>
        ))}
      </ul>
    </div>
  )
}
