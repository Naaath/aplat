// The destination, anchored on the canvas before the first fork: every path is measured against it (the glossary).
import { goToDestination } from '../commands/gestures.ts'
import { ViewportPortal } from '@xyflow/react'
import styles from './canvas.module.css'
import type { Anchor } from './boxes.ts'
import { WORDS } from './words.ts'

export function Destination({ anchor, text, to }: { anchor: Anchor; text: string; to: { x: number; y: number } }) {
  const { x, y, w, h } = anchor
  return (
    <ViewportPortal>
      <svg className={styles.anchor} aria-hidden="true">
        <path d={`M${x + w} ${y + h / 2} L${to.x} ${to.y}`} />
      </svg>
      <button
        type="button"
        className={`${styles.anchored} nopan nodrag`}
        aria-label={WORDS.destination.named(text)}
        title={WORDS.destination.title}
        onClick={goToDestination}
        style={{
          transform: `translate(${x}px, ${y + h / 2}px) translateY(-50%)`,
          width: w,
          minHeight: h,
        }}
      >
        <small>{WORDS.destination.kind}</small>
        <span>{text}</span>
      </button>
    </ViewportPortal>
  )
}
