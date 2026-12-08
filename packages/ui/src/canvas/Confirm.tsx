// The second gesture an irreversible decision takes: a modal that quotes the fork's pre-mortem before deciding. Radix
// keeps the focus in it and the page behind it out of reach, so no key or click acts behind it (docs/sources.md).
import { hasPremortem, type Id } from '@aplat/engine'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { useRef, type MouseEvent } from 'react'
import { useSync } from '../sync/page.ts'
import styles from './canvas.module.css'
import { cancel, decide, useGestures } from '../commands/gestures.ts'
import { WORDS } from './words.ts'

export function Confirm({ settled }: { settled: (fork: Id) => void }) {
  const confirming = useGestures((state) => state.confirming)
  const confirmer = useRef<HTMLButtonElement>(null)
  const fork = useSync((state) => (confirming ? state.display.items[confirming.fork] : undefined))
  if (!confirming || fork?.kind !== 'fork') return null
  const label = fork.branches[confirming.branch].label
  const premortem = hasPremortem(fork) ? (fork.premortem ?? '').trim() : ''
  const opposite = (fork.opposite ?? '').trim()
  const tripwire = (fork.tripwire ?? '').trim()
  const { opener } = confirming
  const decideIt = () => {
    if (confirming.confirm) confirming.confirm()
    else decide(confirming.fork, confirming.branch, true)
  }
  // A second click on the same branch confirms, a click anywhere else gives up. The page behind takes no pointer, so the
  // branch is found by where it is drawn.
  const again = ({ clientX: x, clientY: y }: MouseEvent) => {
    const drawn = document.querySelector(
      `.react-flow__node[data-id="${confirming.fork}"] [data-branch="${confirming.branch}"]`,
    )
    const at = drawn?.getBoundingClientRect()
    if (at && x >= at.left && x <= at.right && y >= at.top && y <= at.bottom && premortem) decideIt()
    else cancel()
  }
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && cancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={styles.veil} onClick={again} />
        <AlertDialog.Content
          className={styles.confirm}
          // Enter confirms, Escape gives up.
          onOpenAutoFocus={(event) => {
            if (!premortem) return
            event.preventDefault()
            confirmer.current?.focus()
          }}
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
            <div>
              <p>
                {premortem ? (
                  <>
                    <strong>{WORDS.confirm.premortem}</strong> {premortem}
                  </>
                ) : (
                  WORDS.confirm.noPremortem
                )}
              </p>
              {opposite && (
                <p>
                  <strong>{WORDS.confirm.opposite}</strong> {opposite}
                </p>
              )}
              {tripwire && (
                <p>
                  <strong>{WORDS.confirm.tripwire}</strong> {tripwire}
                </p>
              )}
            </div>
          </AlertDialog.Description>
          <div className={styles.actions}>
            {premortem && (
              <AlertDialog.Action ref={confirmer} className={styles.danger} onClick={decideIt}>
                {WORDS.confirm.confirm(label)} <kbd aria-hidden="true">Enter</kbd>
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
