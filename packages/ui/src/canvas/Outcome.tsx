import { Handle, Position, type NodeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import type { BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { useBox } from './useBox.ts'
import { Warnings } from './Warnings.tsx'
import { WORDS } from './words.ts'

/**
 * An outcome: where a path ends, drawn as the decision-tree triangle whose point meets the branches that lead to it,
 * with its text in the box it heads; filled once it is the only one still possible. The shape is drawn in SVG, so a
 * rejected outcome's outline can be dashed like every rejected box.
 */
export function Outcome({ data, selected }: NodeProps<BoxNode>) {
  const { item, rejected, fresh, warnings } = useBox(data.id)
  const only = useSync((state) => state.reached === data.id)
  if (item?.kind !== 'outcome') return null
  const state = rejected ? styles.rejected : only ? styles.reached : ''
  return (
    <div className={[styles.box, styles.outcome, state, selected ? styles.selected : ''].join(' ')}>
      <svg className={styles.shape} viewBox="0 0 200 48" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="20,1 199,1 199,47 20,47 1,24" vectorEffect="non-scaling-stroke" />
      </svg>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span className={styles.text}>{item.text}</span>
      {fresh && <span className={styles.new}>{WORDS.fork.new}</span>}
      <Warnings item={item} warnings={warnings} />
    </div>
  )
}
