import { Handle, Position, type NodeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import type { BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { useBox } from './useBox.ts'

/** An outcome: a box with a triangle, where a path ends; filled once it is the only one still possible. */
export function Outcome({ data, selected }: NodeProps<BoxNode>) {
  const { item, rejected, fresh } = useBox(data.id)
  const only = useSync((state) => {
    const outcomes = [...state.live].filter((id) => state.display.items[id]?.kind === 'outcome')
    return outcomes.length === 1 && outcomes[0] === data.id
  })
  if (item?.kind !== 'outcome') return null
  const state = rejected ? styles.rejected : only ? styles.reached : ''
  return (
    <div className={[styles.box, styles.outcome, state, selected ? styles.selected : ''].join(' ')}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span className={styles.text}>{item.text}</span>
      {fresh && <span className={styles.new}>New</span>}
    </div>
  )
}
