// The page sets CSS custom properties inline (`--grow`, `--lines`): React's style type learns their name shape.
import type { CSSProperties as Style } from 'react'

declare module 'react' {
  interface CSSProperties {
    [property: `--${string}`]: string | number
  }
}

export type CustomProperties = Style
