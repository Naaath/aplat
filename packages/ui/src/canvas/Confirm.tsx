// The second gesture an irreversible decision takes: a modal that quotes the fork's pre-mortem before deciding. Radix
// keeps the focus in it and the page behind it out of reach, so no key or click acts behind it (docs/sources.md).
import { hasPremortem, type Id } from '@aplat/engine'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { useSync } from '../sync/page.ts'
import styles from './canvas.module.css'
import { cancel, decide, useGestures } from '../commands/gestures.ts'
import { WORDS } from './words.ts'

export function Confirm({ settled }: { settled: (fork: Id) => void }) {
  const confirming = useGestures((state) => state.confirming)
  const fork = useSync((state) => (confirming ? state.display.items[confirming.fork] : undefined))
  if (!confirming || fork?.kind !== 'fork') return null
  const label = fork.branches[confirming.branch].label
  const premortem = hasPremortem(fork) ? (fork.premortem ?? '').trim() : ''
  const { opener } = confirming
  const decideIt = () => {
    if (confirming.confirm) confirming.confirm()
    else decide(confirming.fork, confirming.branch, true)
  }
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && cancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={styles.veil} />
        <AlertDialog.Content
          className={styles.confirm}
          // The focus goes back where the gesture came from while it is still there; a box decided from the canvas
          // keeps it; a panel row that left the list lets the panel give it to the next row.
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (opener?.isConnected) opener.focus({ preventScroll: true })
            else if (!opener || opener.closest('main')) settled(confirming.fork)
          }}
        >
          <AlertDialog.Title asChild>
            <p>
              <strong>{WORDS.confirm.irreversible}</strong>
              {WORDS.confirm.decide(label, fork.text)}
            </p>
          </AlertDialog.Title>
          <AlertDialog.Description asChild>
            <p>
              {premortem ? (
                <>
                  <strong>{WORDS.confirm.premortem}</strong> {premortem}
                </>
              ) : (
                WORDS.confirm.noPremortem
              )}
            </p>
          </AlertDialog.Description>
          <div className={styles.actions}>
            {premortem && (
              <AlertDialog.Action className={styles.danger} onClick={decideIt}>
                {WORDS.confirm.confirm(label)}
              </AlertDialog.Action>
            )}
            <AlertDialog.Cancel>
              {WORDS.confirm.cancel} <kbd>Esc</kbd>
            </AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
