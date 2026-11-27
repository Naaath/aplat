// The line that says what the branch under the pointer or the focus would reject, while its boxes recede.
import type { Id } from '@aplat/engine'
import { useSync } from '../sync/page.ts'
import styles from './canvas.module.css'
import { plural, projected, useGestures } from '../commands/gestures.ts'

export function Projection({ falls }: { falls: ReadonlySet<Id> }) {
  const projecting = useGestures(projected)
  const display = useSync((state) => state.display)
  const live = useSync((state) => state.live)
  const fork = projecting ? display.items[projecting.fork] : undefined
  let line = ''
  if (projecting && fork?.kind === 'fork' && fork.decidedBy === 'user' && fork.chosen !== projecting.branch) {
    const count = (kind: 'fork' | 'outcome', ids: Iterable<Id>) =>
      [...ids].filter((id) => display.items[id]?.kind === kind).length
    const [forks, outcomes] = [count('fork', falls), count('outcome', falls)]
    const fallen = [forks && plural(forks, 'fork'), outcomes && plural(outcomes, 'outcome')].filter(Boolean)
    const fall =
      fallen.length === 0 ? 'nothing falls' : `${fallen.join(' and ')} ${forks + outcomes === 1 ? 'falls' : 'fall'}`
    const left = count(
      'outcome',
      [...live].filter((id) => !falls.has(id)),
    )
    line = `If “${fork.branches[projecting.branch].label}”: ${fall}, ${plural(left, 'outcome')} left`
  }
  return (
    <p className={styles.projection} role="status">
      {line}
    </p>
  )
}
