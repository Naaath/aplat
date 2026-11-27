// A cue on each canvas edge past which forks or outcomes lie, the new ones counted: one click brings the nearest into
// view. The first session missed an outcome the agent placed off-screen.
import type { Id } from '@aplat/engine'
import { useViewportStore } from '@xyflow/react'
import { useSync } from '../sync/page.ts'
import type { BoxNode } from './boxes.ts'
import styles from './canvas.module.css'
import { beyond } from './offscreen.ts'
import { WORDS } from './words.ts'

export function Offscreen({ nodes, reach }: { nodes: readonly BoxNode[]; reach: (id: Id) => void }) {
  const [x, y, zoom] = useViewportStore((state) => state.transform)
  const width = useViewportStore((state) => state.width)
  const height = useViewportStore((state) => state.height)
  const fresh = useSync((state) => state.fresh)
  const boxes = nodes.flatMap((node) =>
    node.type === 'fork' || node.type === 'outcome'
      ? [
          {
            id: node.data.id,
            ...node.position,
            w: node.width ?? 0,
            h: node.height ?? 0,
            fresh: fresh.has(node.data.id),
          },
        ]
      : [],
  )
  if (width === 0 || height === 0) return null
  return beyond({ x, y, zoom, width, height }, boxes).map(({ side, count, fresh: news, nearest }) => (
    <button
      key={side}
      type="button"
      className={`${styles.cue} ${styles[side]} ${news > 0 ? styles.news : ''}`}
      aria-label={WORDS.offscreen.label(side, count, news)}
      onClick={() => reach(nearest)}
    >
      {WORDS.offscreen.arrow[side]} {WORDS.offscreen.count(count)}
      {news > 0 && <span>{WORDS.offscreen.fresh(news)}</span>}
    </button>
  ))
}
