import { Handle, Position, type NodeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import type { BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { useBox } from './useBox.ts'
import { Warnings } from './Warnings.tsx'

/** An outcome: a box with a triangle, where a path ends; filled once it is the only one still possible. */
export function Outcome({ data, selected }: NodeProps<BoxNode>) {
  const { item, rejected, fresh, warnings } = useBox(data.id)
  const only = useSync((state) => state.reached === data.id)
  if (item?.kind !== 'outcome') return null
  const state = rejected ? styles.rejected : only ? styles.reached : ''
  return (
    <div className={[styles.box, styles.outcome, state, selected ? styles.selected : ''].join(' ')}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span className={styles.text}>{item.text}</span>
      {fresh && <span className={styles.new}>New</span>}
      <Warnings item={item} warnings={warnings} />
    </div>
  )
}
