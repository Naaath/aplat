import { canClose, closes, progress, stacks } from '@aplat/engine'
import { useRef, useState } from 'react'
import { useShallow } from 'zustand/shallow'
import { takeBack, useGestures } from '../commands/gestures.ts'
import { view } from '../commands/view.ts'
import { setLocale, useLocale } from '../sync/locale.ts'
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
const whyDone = (turn: Exclude<ReturnType<typeof round>, 'open'>): string => WORDS.top[turn]

/** The history: whether there is something to undo, to redo. */
function History() {
  const undo = useSync((state) => stacks(state.log, 'user').undo.length > 0 || state.pending.length > 0)
  const redo = useSync((state) => stacks(state.log, 'user').redo.length > 0)
  const stopped = useSync((state) => state.link === 'stopped')
  return (
    <>
      {(
        [
          ['undo', '↶', undo],
          ['redo', '↷', redo],
        ] as const
      ).map(([type, arrow, some]) => (
        <button
          key={type}
          type="button"
          className={styles.quietly}
          aria-label={WORDS.top[type]}
          title={WORDS.top[type]}
          disabled={!some || stopped}
          onClick={() => void takeBack(type).then(view.show)}
        >
          {arrow}
        </button>
      ))}
    </>
  )
}

/** The subject as the agent reads it back. */
function Json() {
  const subject = useSync((state) => state.display)
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const show = () => {
    setOpen(true)
    dialog.current?.showModal()
  }
  return (
    <>
      <button type="button" className={`${styles.quietly} ${styles.spare}`} onClick={show}>
        {WORDS.top.json}
      </button>
      <dialog ref={dialog} className={styles.json} aria-label={WORDS.top.jsonTitle} onClose={() => setOpen(false)}>
        <header>
          <strong>{WORDS.top.jsonTitle}</strong>
          <button type="button" className={styles.quietly} onClick={() => dialog.current?.close()}>
            {WORDS.top.close}
          </button>
        </header>
        {open && <pre>{JSON.stringify(subject, null, 2)}</pre>}
      </dialog>
    </>
  )
}

const chip = (tone: string | undefined, text: string) => <span className={`${styles.chip} ${tone}`}>{text}</span>

/** Where the subject stands: the forks to decide, the irreversible ones among them, the outcomes still possible. */
function Chips() {
  const { open, decided } = useSync(useShallow((state) => progress(state.display)))
  const items = useSync((state) => state.display.items)
  const live = useSync((state) => state.live)
  const reached = useSync((state) => state.reached)
  const all = [...live].flatMap((id) => items[id] ?? [])
  const final = all.filter(
    (item) => item.kind === 'fork' && item.decidedBy === 'user' && item.irreversible && item.chosen === null,
  ).length
  const outcomes = all.filter((item) => item.kind === 'outcome').length
  const only = reached ? items[reached]?.text : undefined
  return (
    <div className={styles.chips}>
      {open > 0 && chip(styles.open, WORDS.top.open(open))}
      {open === 0 && decided > 0 && chip(styles.decided, WORDS.top.everythingDecided)}
      {decided > 0 && chip(styles.decided, WORDS.top.decided(decided))}
      {final > 0 && chip(styles.irreversible, WORDS.top.irreversible(final))}
      {only ? chip(styles.decided, `▷ ${only}`) : outcomes > 0 && chip('', WORDS.top.outcomes(outcomes))}
    </div>
  )
}

export function TopBar() {
  const lang = useLocale((state) => state.locale)
  const title = useSync((state) => state.display.title)
  const turn = useSync(round)
  const stopped = useSync((state) => state.link === 'stopped')
  const hiding = useGestures((state) => state.hiding)
  const zoom = useGestures((state) => state.zoom)
  return (
    <header className={styles.top}>
      <h1>{title || WORDS.top.untitled}</h1>
      <Chips />
      <History />
      <button
        type="button"
        className={`${styles.quietly} ${styles.spare}`}
        aria-pressed={hiding}
        onClick={() => useGestures.setState({ hiding: !hiding })}
      >
        {WORDS.top.hide}
      </button>
      <button type="button" className={`${styles.quietly} ${styles.zoom}`} title={WORDS.top.fit} onClick={view.fit}>
        {WORDS.top.zoom(zoom)}
      </button>
      <Json />
      <button
        type="button"
        className={`${styles.quietly} ${styles.spare}`}
        aria-label={WORDS.top.langLabel}
        onClick={() => setLocale(lang === 'fr' ? 'en' : 'fr')}
      >
        {lang === 'fr' ? 'FR' : 'EN'}
      </button>
      <span
        id="done-why"
        className={`${styles.status} ${turn === 'sent' && !stopped ? styles.sent : ''}`}
        role="status"
      >
        {stopped ? WORDS.top.stopped : turn === 'open' ? '' : whyDone(turn)}
      </span>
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
