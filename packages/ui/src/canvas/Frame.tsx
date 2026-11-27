import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { Text } from './Text.tsx'
import { useBox } from './useBox.ts'
import { WORDS } from './words.ts'

/** A frame: the boxes of one track, grouped under its name. */
export function Frame({ data, selected }: NodeProps<BoxNode>) {
  const { item, fresh } = useBox(data.id)
  if (item?.kind !== 'frame') return null
  return (
    <div className={[styles.frame, selected ? styles.selected : ''].join(' ')}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Text id={data.id} text={item.text} className={styles.title} />
      {fresh && <span className={styles.new}>{WORDS.fork.new}</span>}
    </div>
  )
}
