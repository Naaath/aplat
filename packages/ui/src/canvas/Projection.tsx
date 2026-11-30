// The line that says what the branch under the pointer or the focus would reject, while its boxes recede.
import type { Id } from '@aplat/engine'
import { useSync } from '../sync/page.ts'
import styles from './canvas.module.css'
import { projected, useGestures } from '../commands/gestures.ts'
import { WORDS } from './words.ts'

export function Projection({ falls }: { falls: ReadonlySet<Id> }) {
  const projecting = useGestures(projected)
  const display = useSync((state) => state.display)
  const live = useSync((state) => state.live)
  const fork = projecting ? display.items[projecting.fork] : undefined
  // What a gesture has just said shows over the projection of the branch still under the pointer.
  const shown = useGestures((state) => state.shown)
  let line = ''
  if (projecting && fork?.kind === 'fork' && fork.decidedBy === 'user' && fork.chosen === projecting.branch) {
    line = WORDS.again(fork.branches[projecting.branch].label)
  } else if (projecting && fork?.kind === 'fork' && fork.decidedBy === 'user' && fork.chosen !== projecting.branch) {
    const count = (kind: 'fork' | 'outcome', ids: Iterable<Id>) =>
      [...ids].filter((id) => display.items[id]?.kind === kind).length
    const left = count(
      'outcome',
      [...live].filter((id) => !falls.has(id)),
    )
    line = WORDS.projection(fork.branches[projecting.branch].label, count('fork', falls), count('outcome', falls), left)
  }
  return (
    <p className={styles.projection} role="status">
      {shown || line}
    </p>
  )
}
