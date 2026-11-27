// Text measured the way the boxes wrap it, so each box is laid out as tall as its text and never cuts it.

/** How many lines `text` takes in `width` px in `font` (a CSS font shorthand). */
export type Lines = (text: string, font: string, width: number) => number

/**
 * Lines of `text` wrapped greedily at spaces in `width`, a word wider than the line broken where it overflows, as
 * CSS wraps with `overflow-wrap: anywhere`; whitespace collapses, as `white-space: normal` does. Pure.
 */
function wrap(widthOf: (text: string) => number, text: string, width: number): number {
  const words = text.trim().split(/\s+/).filter(Boolean)
  let lines = 1
  let line = ''
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (widthOf(candidate) <= width) {
      line = candidate
      continue
    }
    if (line) lines += 1
    line = ''
    for (const char of word) {
      if (line && widthOf(line + char) > width) {
        lines += 1
        line = ''
      }
      line += char
    }
  }
  return lines
}

let context: CanvasRenderingContext2D | null | undefined

/** Lines as the browser draws them, measured on a canvas with the page's own fonts. */
export const measured: Lines = (text, font, width) => {
  context ??= document.createElement('canvas').getContext('2d')
  const ctx = context
  if (!ctx) return Math.max(1, Math.ceil((text.length * 8) / width))
  ctx.font = font
  return wrap((part) => ctx.measureText(part).width, text, width)
}
