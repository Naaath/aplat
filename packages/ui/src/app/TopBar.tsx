import { canClose, closes, progress } from '@aplat/engine'
import { useShallow } from 'zustand/shallow'
import { send, useSync } from '../sync/page.ts'
import type { SyncState } from '../sync/store.ts'
import styles from './app.module.css'

/**
 * Where the round stands: Done on its way; nothing written by anyone since the last Done, so another Done would hand
 * the agent an empty round; nothing written yet; or a round to hand back.
 */
function round({ pending, log }: SyncState): 'sending' | 'sent' | 'empty' | 'open' {
  if (pending.some(({ request: { ops } }) => ops.length === 1 && ops[0]?.type === 'done')) return 'sending'
  if (canClose(log)) return 'open'
  return log.some(closes) ? 'sent' : 'empty'
}

/** Why Done is off, shown beside it and read as its description. */
const WHY: Record<Exclude<ReturnType<typeof round>, 'open'>, string> = {
  sending: 'Sending…',
  sent: 'Sent: the agent has this round',
  empty: 'Nothing to send yet',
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
      <span
        id="done-why"
        className={`${styles.status} ${turn === 'sent' && !stopped ? styles.sent : ''}`}
        role="status"
      >
        {stopped ? 'This page can no longer change the subject' : turn === 'open' ? '' : WHY[turn]}
      </span>
      <button
        type="button"
        className={styles.done}
        disabled={turn !== 'open' || stopped}
        aria-describedby="done-why"
        onClick={() => void send([{ type: 'done' }])}
      >
        Done <span>· send this round to the agent</span>
      </button>
    </header>
  )
}
