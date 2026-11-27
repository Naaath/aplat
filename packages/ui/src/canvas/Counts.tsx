import styles from './boxes.module.css'
import { WORDS } from './words.ts'

/** The notes and dangers on a box, counted where they fold away at a distance (zoom.ts); nothing up close. */
export function Counts({ notes, dangers }: { notes: number; dangers: number }) {
  if (notes + dangers === 0) return null
  return (
    <span className={styles.counts} title={WORDS.counts(notes, dangers)}>
      {notes > 0 && <span className={styles.notes}>{notes}</span>}
      {dangers > 0 && <span className={styles.dangers}>!{dangers}</span>}
    </span>
  )
}
