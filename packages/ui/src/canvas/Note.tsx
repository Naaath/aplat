import { Handle, Position, type NodeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import { who, type BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { swapKind } from '../commands/gestures.ts'
import { useBox } from './useBox.ts'

/** A note: a fact with its source, attached to the box it concerns. */
export function Note({ data, selected }: NodeProps<BoxNode>) {
  const { item, rejected, fresh, createdBy } = useBox(data.id)
  const stopped = useSync((sync) => sync.link === 'stopped')
  if (item?.kind !== 'note') return null
  return (
    <div
      className={[styles.box, styles.note, rejected ? styles.rejected : '', selected ? styles.selected : ''].join(' ')}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Handle type="source" position={Position.Top} isConnectable={false} />
      <span className={styles.kind}>Note</span>
      <span className={styles.text}>{item.text}</span>
      {fresh && <span className={styles.new}>New</span>}
      <div className={styles.foot}>
        {createdBy && <span>by {who(createdBy)}</span>}
        <button
          type="button"
          className={`${styles.swap} nodrag`}
          aria-label={`Make “${item.text}” a danger`}
          disabled={stopped}
          onClick={() => swapKind(data.id)}
        >
          Make it a danger
        </button>
      </div>
    </div>
  )
}
