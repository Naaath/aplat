// A branch: its wire from the fork to the box it leads to, and its label, which the fork draws at its port and
// which decides the branch.
import type { BranchIndex, Id } from '@aplat/engine'
import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import type { BranchEdge, BranchState } from './boxes.ts'
import styles from './branch.module.css'
import { decide, project, unproject } from '../commands/gestures.ts'

type Pill = { fork: Id; branch: BranchIndex; label: string; question: string; state: BranchState; dim: boolean }

const ADVICE: Record<BranchState, string> = {
  chosen: 'decided',
  rejected: 'rejected by the decision',
  recommended: 'recommended by the agent',
  open: '',
  world: 'the world decides: both branches stay in play',
}

/** A branch's label: a button that decides the branch, or a plain label where the world decides. */
export function BranchLabel({ fork, branch, label, question, state, dim }: Pill) {
  const stopped = useSync((sync) => sync.link === 'stopped')
  const className = [styles.pill, styles[state], dim ? styles.dim : ''].join(' ')
  const text = state === 'chosen' ? `✓ ${label}` : label
  const advice = ADVICE[state]
  if (state === 'world') {
    return (
      <span className={className} title={`“${label}”: ${advice}`}>
        {text}
      </span>
    )
  }
  return (
    <button
      type="button"
      className={`${className} nodrag nopan`}
      aria-pressed={state === 'chosen'}
      aria-label={
        state === 'chosen'
          ? `“${label}”, decided, on “${question}”`
          : `Decide “${label}” on “${question}”${advice ? `, ${advice}` : ''}`
      }
      title={label}
      disabled={stopped}
      onClick={() => decide(fork, branch)}
      onPointerEnter={() => project('pointer', fork, branch)}
      onPointerLeave={() => unproject('pointer')}
      onFocus={() => project('focus', fork, branch)}
      onBlur={() => unproject('focus')}
    >
      {text}
    </button>
  )
}

export function Branch({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}: EdgeProps<BranchEdge>) {
  const [path] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition })
  if (!data) return null
  const className = `${styles.wire} ${styles[data.state]} ${data.dim ? styles.dim : ''}`
  return <BaseEdge path={path} markerEnd={markerEnd} className={className} />
}
