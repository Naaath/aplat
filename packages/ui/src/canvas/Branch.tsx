// A branch: its wire from the fork to the box it leads to, and its label.
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/react'
import type { BranchEdge, BranchState } from './boxes.ts'
import styles from './branch.module.css'

type Pill = { label: string; state: BranchState; dim: boolean }

const ADVICE: Record<BranchState, string> = {
  chosen: 'decided',
  rejected: 'rejected by the decision',
  recommended: 'recommended by the agent',
  open: 'open',
  world: 'the world decides: both branches stay in play',
}

/** A branch's label: both weigh the same; only the recommendation's dashed outline sets one apart. */
export function BranchLabel({ label, state, dim }: Pill) {
  const className = [styles.pill, styles[state], dim ? styles.dim : ''].join(' ')
  return (
    <span className={className} title={`“${label}”: ${ADVICE[state]}`}>
      {state === 'chosen' ? `✓ ${label}` : label}
    </span>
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
  const [path, x, y] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition })
  if (!data) return null
  const offset = data.shared ? (data.branch === 0 ? -15 : 15) : 0
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        className={`${styles.wire} ${styles[data.state]} ${data.dim ? styles.dim : ''}`}
      />
      <EdgeLabelRenderer>
        <div className={styles.at} style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y + offset}px)` }}>
          <BranchLabel {...data} />
        </div>
      </EdgeLabelRenderer>
    </>
  )
}
