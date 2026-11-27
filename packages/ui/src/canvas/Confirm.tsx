// The second gesture an irreversible decision takes: it quotes the fork's pre-mortem before deciding.
import { hasPremortem, type Id } from '@aplat/engine'
import { useEffect, useRef } from 'react'
import { useSync } from '../sync/page.ts'
import styles from './canvas.module.css'
import { cancel, decide, useGestures } from '../commands/gestures.ts'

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
    if (decided) decide(confirming.fork, confirming.branch, true)
    else cancel()
    settled(confirming.fork)
  }
  return (
    <div className={styles.confirm} role="alertdialog" aria-labelledby="confirm-title" aria-describedby="confirm-why">
      <p id="confirm-title">
        <strong>Irreversible.</strong> Decide “{label}” on “{fork.text}”
      </p>
      <p id="confirm-why">
        {premortem ? (
          <>
            <strong>Pre-mortem:</strong> {premortem}
          </>
        ) : (
          'This fork has no pre-mortem yet. Ask the agent to write one, then decide.'
        )}
      </p>
      <div className={styles.actions}>
        {premortem && (
          <button ref={first} type="button" className={styles.danger} onClick={() => close(true)}>
            Decide “{label}”
          </button>
        )}
        <button ref={premortem ? undefined : first} type="button" onClick={() => close(false)}>
          Cancel <kbd>Esc</kbd>
        </button>
      </div>
    </div>
  )
}
