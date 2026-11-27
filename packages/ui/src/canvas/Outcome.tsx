import { Handle, Position, useViewportStore, type NodeProps } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import type { BoxNode } from './boxes.ts'
import styles from './boxes.module.css'
import { Text } from './Text.tsx'
import { useBox } from './useBox.ts'
import { Counts } from './Counts.tsx'
import { Warnings } from './Warnings.tsx'
import { fitting, growth } from './zoom.ts'
import { WORDS } from './words.ts'

/**
 * An outcome: where a path ends, drawn as the decision-tree triangle whose point meets the branches that lead to it,
 * with its text in the box it heads; filled once it is the only one still possible. The shape is drawn in SVG, so a
 * rejected outcome's outline can be dashed like every rejected box.
 */
export function Outcome({ data, selected, width = 200, height = 48 }: NodeProps<BoxNode>) {
  const { item, rejected, fresh, warnings, notes, dangers } = useBox(data.id)
  const grow = useViewportStore((sync) => growth(sync.transform[2]))
  const only = useSync((state) => state.reached === data.id)
  if (item?.kind !== 'outcome') return null
  const state = rejected ? styles.rejected : only ? styles.reached : ''
  return (
    <div className={[styles.box, styles.outcome, state, selected ? styles.selected : ''].join(' ')}>
      <svg className={styles.shape} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <polygon
          points={`20,1 ${width - 1},1 ${width - 1},${height - 1} 20,${height - 1} 1,${height / 2}`}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Text
        id={data.id}
        text={item.text}
        className={styles.text}
        title={item.text}
        style={{ '--lines': fitting(height, 10 * grow, 16 * grow) }}
      />
      {fresh && <span className={styles.new}>{WORDS.fork.new}</span>}
      <Warnings item={item} warnings={warnings} />
      <Counts notes={notes} dangers={dangers} />
    </div>
  )
}
