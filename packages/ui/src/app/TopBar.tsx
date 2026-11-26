import { closes, progress } from '@aplat/engine'
import { useShallow } from 'zustand/shallow'
import { send, useSync } from '../sync/page.ts'
import type { SyncState } from '../sync/store.ts'
import styles from './app.module.css'

/**
 * Where the round stands: Done on its way; Done received and nothing written by the user since, so another Done
 * would hand the agent an empty round; or the user's turn.
 */
function round({ pending, log }: SyncState): 'sending' | 'sent' | 'open' {
  if (pending.some((gesture) => gesture.ops.length === 1 && gesture.ops[0]?.type === 'done')) return 'sending'
  const mine = log.findLast((entry) => entry.actor === 'user')
  return pending.length === 0 && mine && closes(mine) ? 'sent' : 'open'
}

export function TopBar() {
  const title = useSync((state) => state.display.title)
  const { open, decided } = useSync(useShallow((state) => progress(state.display)))
  const turn = useSync(round)
  const stopped = useSync((state) => state.link === 'stopped')
  return (
    <header className={styles.top}>
      <h1>{title || 'Untitled subject'}</h1>
      <div className={styles.chips}>
        {open > 0 && <span className={`${styles.chip} ${styles.open}`}>{open} open</span>}
        {open === 0 && decided > 0 && <span className={`${styles.chip} ${styles.decided}`}>Everything is decided</span>}
        {decided > 0 && <span className={`${styles.chip} ${styles.decided}`}>{decided} decided</span>}
      </div>
      <span className={styles.status} role="status">
        {turn === 'sent' ? 'Sent: the agent has this round' : turn === 'sending' ? 'Sending…' : ''}
      </span>
      <button
        type="button"
        className={styles.done}
        disabled={turn !== 'open' || stopped}
        onClick={() => void send([{ type: 'done' }])}
      >
        Done <span>· send this round to the agent</span>
      </button>
    </header>
  )
}
