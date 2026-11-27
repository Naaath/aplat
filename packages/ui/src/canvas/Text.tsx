// A box's text, written on the canvas: double-click or Enter opens it, Enter keeps it, Escape drops it.
import type { Id } from '@aplat/engine'
import type { CSSProperties } from 'react'
import { finishEdit, useGestures } from '../commands/gestures.ts'
import { view } from '../commands/view.ts'
import styles from './boxes.module.css'
import { WORDS } from './words.ts'

type Props = { id: Id; text: string; className?: string; style?: CSSProperties; title?: string }

export function Text({ id, text, className, style, title }: Props) {
  const editing = useGestures((state) => state.editing === id)
  if (!editing) {
    return (
      <span className={className} style={style} title={title}>
        {text}
      </span>
    )
  }
  const close = (kept: string | null) => {
    finishEdit(id, kept)
    view.show([id])
  }
  return (
    <textarea
      className={`${className ?? ''} ${styles.writing} nodrag nopan nowheel`}
      aria-label={WORDS.edit(text)}
      defaultValue={text}
      ref={(field) => {
        // The text opens where the user asked for it: taking the focus is the gesture's point.
        if (field && document.activeElement !== field) {
          field.focus({ preventScroll: true })
          field.select()
        }
      }}
      onBlur={(event) => close(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          close(event.currentTarget.value)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          close(null)
        }
      }}
    />
  )
}
