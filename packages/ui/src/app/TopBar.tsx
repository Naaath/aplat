import { canClose, closes, progress } from '@aplat/engine'
import { useShallow } from 'zustand/shallow'
import { useGestures } from '../commands/gestures.ts'
import { send, useSync } from '../sync/page.ts'
import type { SyncState } from '../sync/store.ts'
import styles from './app.module.css'
import { WORDS } from './words.ts'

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
  sending: WORDS.top.sending,
  sent: WORDS.top.sent,
  empty: WORDS.top.empty,
}

export function TopBar() {
  const title = useSync((state) => state.display.title)
  const { open, decided } = useSync(useShallow((state) => progress(state.display)))
  const turn = useSync(round)
  const stopped = useSync((state) => state.link === 'stopped')
  const framing = useGestures((state) => state.framing)
  return (
    <header className={styles.top}>
      <h1>{title || WORDS.top.untitled}</h1>
      <div className={styles.chips}>
        {open > 0 && <span className={`${styles.chip} ${styles.open}`}>{WORDS.top.open(open)}</span>}
        {open === 0 && decided > 0 && (
          <span className={`${styles.chip} ${styles.decided}`}>{WORDS.top.everythingDecided}</span>
        )}
        {decided > 0 && <span className={`${styles.chip} ${styles.decided}`}>{WORDS.top.decided(decided)}</span>}
      </div>
      <span
        id="done-why"
        className={`${styles.status} ${turn === 'sent' && !stopped ? styles.sent : ''}`}
        role="status"
      >
        {stopped ? WORDS.top.stopped : turn === 'open' ? '' : WHY[turn]}
      </span>
      <button
        type="button"
        className={styles.framing}
        aria-pressed={framing}
        onClick={() => useGestures.setState({ framing: !framing })}
      >
        {WORDS.top.framing}
      </button>
      <button
        type="button"
        className={styles.done}
        disabled={turn !== 'open' || stopped}
        aria-describedby="done-why"
        onClick={() => void send([{ type: 'done' }])}
      >
        {WORDS.top.done} <span>{WORDS.top.doneWhat}</span>
      </button>
    </header>
  )
}
