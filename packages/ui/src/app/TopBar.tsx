import { progress } from '@aplat/engine'
import { useShallow } from 'zustand/shallow'
import { useSync } from '../sync/page.ts'
import styles from './app.module.css'

export function TopBar() {
  const title = useSync((state) => state.display.title)
  const { open, decided } = useSync(useShallow((state) => progress(state.display)))
  return (
    <header className={styles.top}>
      <h1>{title || 'Untitled subject'}</h1>
      <div className={styles.chips}>
        {open > 0 && <span className={`${styles.chip} ${styles.open}`}>{open} open</span>}
        {open === 0 && decided > 0 && <span className={`${styles.chip} ${styles.decided}`}>Everything is decided</span>}
        {decided > 0 && <span className={`${styles.chip} ${styles.decided}`}>{decided} decided</span>}
      </div>
    </header>
  )
}
