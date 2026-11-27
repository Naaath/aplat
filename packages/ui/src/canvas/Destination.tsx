// The destination, anchored on the canvas before the first fork: every path is measured against it (the glossary).
import { ViewportPortal, useViewportStore } from '@xyflow/react'
import styles from './canvas.module.css'
import type { Anchor } from './boxes.ts'
import { WORDS } from './words.ts'
import { fitting, growth } from './zoom.ts'

export function Destination({ anchor, text, to }: { anchor: Anchor; text: string; to: { x: number; y: number } }) {
  const grow = useViewportStore((state) => growth(state.transform[2]))
  const { x, y, w, h } = anchor
  return (
    <ViewportPortal>
      <svg className={styles.anchor} aria-hidden="true">
        <path d={`M${x + w} ${y + h / 2} L${to.x} ${to.y}`} />
      </svg>
      <div
        className={styles.anchored}
        role="note"
        aria-label={WORDS.destination.named(text)}
        title={text}
        style={{
          transform: `translate(${x}px, ${y}px)`,
          width: w,
          height: h,
          '--lines': fitting(h, 23 * grow, 17 * grow),
        }}
      >
        <small>{WORDS.destination.kind}</small>
        <span>{text}</span>
      </div>
    </ViewportPortal>
  )
}
