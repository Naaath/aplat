import { Handle, Position, type NodeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import type { BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { swapKind } from '../commands/gestures.ts'
import { Text } from './Text.tsx'
import { useBox } from './useBox.ts'
import { WORDS } from './words.ts'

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
      <span className={styles.kind}>{WORDS.note.kind}</span>
      <Text id={data.id} text={item.text} className={styles.text} />
      {fresh && <span className={styles.new}>{WORDS.fork.new}</span>}
      <div className={styles.foot}>
        {createdBy && <span>{WORDS.box.by(createdBy)}</span>}
        <button
          type="button"
          className={`${styles.swap} nodrag`}
          aria-label={WORDS.note.swapOne(item.text)}
          disabled={stopped}
          onClick={() => swapKind(data.id)}
        >
          {WORDS.note.swap}
        </button>
      </div>
    </div>
  )
}
