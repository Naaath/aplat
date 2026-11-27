// The second gesture an irreversible decision takes: it quotes the fork's pre-mortem before deciding.
import { hasPremortem, type Id } from '@aplat/engine'
import { useEffect, useRef } from 'react'
import { useSync } from '../sync/page.ts'
import styles from './canvas.module.css'
import { cancel, decide, useGestures } from '../commands/gestures.ts'
import { WORDS } from './words.ts'

export function Confirm({ settled }: { settled: (fork: Id) => void }) {
  const confirming = useGestures((state) => state.confirming)
  const fork = useSync((state) => (confirming ? state.display.items[confirming.fork] : undefined))
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (confirming) first.current?.focus()
  }, [confirming])
  if (!confirming || fork?.kind !== 'fork') return null
  const label = fork.branches[confirming.branch].label
  const premortem = hasPremortem(fork) ? (fork.premortem ?? '').trim() : ''
  const close = (decided: boolean) => {
    if (decided && confirming.confirm) confirming.confirm()
    else if (decided) decide(confirming.fork, confirming.branch, true)
    else cancel()
    settled(confirming.fork)
  }
  return (
    <div className={styles.confirm} role="alertdialog" aria-labelledby="confirm-title" aria-describedby="confirm-why">
      <p id="confirm-title">
        <strong>{WORDS.confirm.irreversible}</strong>
        {WORDS.confirm.decide(label, fork.text)}
      </p>
      <p id="confirm-why">
        {premortem ? (
          <>
            <strong>{WORDS.confirm.premortem}</strong> {premortem}
          </>
        ) : (
          WORDS.confirm.noPremortem
        )}
      </p>
      <div className={styles.actions}>
        {premortem && (
          <button ref={first} type="button" className={styles.danger} onClick={() => close(true)}>
            {WORDS.confirm.confirm(label)}
          </button>
        )}
        <button ref={premortem ? undefined : first} type="button" onClick={() => close(false)}>
          {WORDS.confirm.cancel} <kbd>Esc</kbd>
        </button>
      </div>
    </div>
  )
}
