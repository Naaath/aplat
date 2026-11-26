import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { useBox } from './useBox.ts'

/** A danger: a consequence you would not see by reading the question, attached to the box that carries it. */
export function Danger({ data, selected }: NodeProps<BoxNode>) {
  const { item, rejected, fresh } = useBox(data.id)
  if (item?.kind !== 'danger') return null
  return (
    <div
      className={[styles.box, styles.danger, rejected ? styles.rejected : '', selected ? styles.selected : ''].join(
        ' ',
      )}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Handle type="source" position={Position.Top} isConnectable={false} />
      <span className={styles.kind}>Danger</span>
      <span className={styles.text}>{item.text}</span>
      {fresh && <span className={styles.new}>New</span>}
    </div>
  )
}
