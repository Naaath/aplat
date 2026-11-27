import { Handle, Position, type NodeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import { who, type BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { swapKind } from '../commands/gestures.ts'
import { useBox } from './useBox.ts'

/** A danger: a consequence you would not see by reading the question, attached to the box that carries it. */
export function Danger({ data, selected }: NodeProps<BoxNode>) {
  const { item, rejected, fresh, createdBy } = useBox(data.id)
  const stopped = useSync((sync) => sync.link === 'stopped')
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
      <div className={styles.foot}>
        {createdBy && <span>by {who(createdBy)}</span>}
        <button
          type="button"
          className={`${styles.swap} nodrag`}
          aria-label={`Make “${item.text}” a note`}
          disabled={stopped}
          onClick={() => swapKind(data.id)}
        >
          Make it a note
        </button>
      </div>
    </div>
  )
}
