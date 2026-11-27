import { Handle, NodeResizer, Position, type NodeProps } from '@xyflow/react'
import { resizeFrame } from '../commands/gestures.ts'
import type { BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { Text } from './Text.tsx'
import { useBox } from './useBox.ts'
import { WORDS } from './words.ts'

/**
 * A frame: the boxes of one track, grouped under its name. Selected, its corners and sides resize it; moving it moves
 * what it holds (Canvas.tsx).
 */
export function Frame({ data, selected }: NodeProps<BoxNode>) {
  const { item, fresh } = useBox(data.id)
  if (item?.kind !== 'frame') return null
  return (
    <div className={[styles.frame, selected ? styles.selected : ''].join(' ')}>
      <NodeResizer
        isVisible={selected}
        minWidth={160}
        minHeight={100}
        color="var(--frame)"
        onResizeEnd={(_event, { x, y, width, height }) => resizeFrame(data.id, { x, y }, { w: width, h: height })}
      />
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Text id={data.id} text={item.text} className={styles.title} />
      {fresh && <span className={styles.new}>{WORDS.fork.new}</span>}
    </div>
  )
}
