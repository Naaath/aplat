// A branch: its wire from the fork to the box it leads to, and its label, which the fork draws at its port and
// which decides the branch.
import type { BranchIndex, Id } from '@aplat/engine'
import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import type { BranchEdge, BranchState } from './boxes.ts'
import styles from './branch.module.css'
import { branchToNew, decide, project, unproject } from '../commands/gestures.ts'
import { ADVICE, WORDS } from './words.ts'

type Pill = {
  fork: Id
  branch: BranchIndex
  label: string
  question: string
  state: BranchState
  dim: boolean
  /** The branch leads nowhere yet: its label offers the outcome it lacks. */
  empty: boolean
}

/** A branch's label: a button that decides the branch, or a plain label where the world decides. */
export function BranchLabel({ fork, branch, label, question, state, dim, empty }: Pill) {
  const stopped = useSync((sync) => sync.link === 'stopped')
  const className = [styles.pill, styles[state], dim ? styles.dim : ''].join(' ')
  const text = state === 'chosen' ? WORDS.branch.chosen(label) : label
  const advice = ADVICE[state]
  if (empty) {
    return (
      <button
        type="button"
        className={`${className} ${styles.empty} nodrag nopan`}
        data-branch={branch}
        aria-label={WORDS.branch.fill(label, question)}
        disabled={stopped}
        onClick={() => branchToNew(fork, branch, null)}
      >
        {WORDS.branch.empty(label)}
      </button>
    )
  }
  if (state === 'world') {
    return (
      <span data-branch={branch} className={className} title={WORDS.branch.world(label)}>
        {text}
      </span>
    )
  }
  return (
    <button
      type="button"
      className={`${className} nodrag nopan`}
      data-branch={branch}
      aria-pressed={state === 'chosen'}
      aria-label={
        state === 'chosen' ? WORDS.branch.decided(label, question) : WORDS.branch.decide(label, question, advice)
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
