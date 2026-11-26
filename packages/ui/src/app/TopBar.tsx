import { useShallow } from 'zustand/shallow'
import { useSync } from '../sync/page.ts'
import type { SyncState } from '../sync/store.ts'
import styles from './app.module.css'

/** The live forks the user decides, open and decided. */
function counts({ display, live }: SyncState) {
  const forks = [...live].flatMap((id) => {
    const item = display.items[id]
    return item?.kind === 'fork' && item.decidedBy === 'user' ? [item] : []
  })
  const open = forks.filter((fork) => fork.chosen === null).length
  return { open, decided: forks.length - open }
}

export function TopBar() {
  const title = useSync((state) => state.display.title)
  const { open, decided } = useSync(useShallow(counts))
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
