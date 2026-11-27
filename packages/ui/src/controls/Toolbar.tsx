// The toolbar over the canvas: one tool per kind of box, from the command table, each with its key. A tool creates
// its box in the middle of the view, or a note or a danger on the selected box, and opens its text for writing.
import type { Item } from '@aplat/engine'
import * as Toolbar from '@radix-ui/react-toolbar'
import { tools } from '../commands/table.ts'
import { view } from '../commands/view.ts'
import { TOOLS } from '../commands/words.ts'
import { useSync } from '../sync/page.ts'
import styles from './controls.module.css'

/** Each kind's glyph, its shape on the canvas: shape and label carry the kind, never colour alone. */
const GLYPH: Record<Item['kind'], string> = {
  fork: styles.fork ?? '',
  outcome: styles.outcome ?? '',
  note: styles.note ?? '',
  danger: styles.danger ?? '',
  frame: styles.frame ?? '',
}

export function Tools() {
  const stopped = useSync((state) => state.link === 'stopped')
  return (
    <Toolbar.Root className={styles.toolbar} aria-label={TOOLS.label}>
      {tools().map(({ command, kind }) => (
        <Toolbar.Button
          key={kind}
          className={styles.tool}
          disabled={stopped}
          title={`${TOOLS[kind]} (${command.keys[0] ?? ''})`}
          onClick={() => command.run({ box: view.selected(), self: true })}
        >
          <span className={`${styles.glyph} ${GLYPH[kind]}`} aria-hidden="true" />
          <span>{TOOLS[kind]}</span>
          <kbd>{command.keys[0]}</kbd>
        </Toolbar.Button>
      ))}
    </Toolbar.Root>
  )
}
