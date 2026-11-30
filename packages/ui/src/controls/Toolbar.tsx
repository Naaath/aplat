// The toolbar over the canvas's bottom: what the pointer does there. Select moves and selects, a kind of box is placed
// where the user clicks, Link draws from one box to another. Each has its key.
import * as Toolbar from '@radix-ui/react-toolbar'
import { Fragment } from 'react'
import { pickTool, useGestures, type Tool } from '../commands/gestures.ts'
import { KEY } from '../commands/table.ts'
import { TOOLS } from '../commands/words.ts'
import { useSync } from '../sync/page.ts'
import styles from './controls.module.css'

/** Each tool's glyph; a kind's is its shape on the canvas: shape and label carry the kind, never colour alone. */
const GLYPH: Record<Tool, string> = {
  select: styles.select ?? '',
  fork: styles.fork ?? '',
  outcome: styles.outcome ?? '',
  note: styles.note ?? '',
  danger: styles.danger ?? '',
  frame: styles.frame ?? '',
  link: styles.link ?? '',
}

const GROUPS: readonly (readonly Tool[])[] = [['select'], ['fork', 'outcome', 'note', 'danger'], ['frame', 'link']]

export function Tools() {
  const stopped = useSync((state) => state.link === 'stopped')
  const tool = useGestures((state) => state.tool)
  return (
    <Toolbar.Root className={styles.toolbar} aria-label={TOOLS.label}>
      {GROUPS.map((group, index) => (
        <Fragment key={group[0]}>
          {index > 0 && <Toolbar.Separator className={styles.separator} />}
          {group.map((one) => (
            <Toolbar.Button
              key={one}
              className={styles.tool}
              aria-pressed={tool === one}
              disabled={stopped && one !== 'select'}
              title={`${TOOLS[one]} (${KEY[one]})`}
              onClick={() => pickTool(one)}
            >
              <span className={`${styles.glyph} ${GLYPH[one]}`} aria-hidden="true" />
              <span>
                {TOOLS[one]} <kbd>{KEY[one]}</kbd>
              </span>
            </Toolbar.Button>
          ))}
        </Fragment>
      ))}
    </Toolbar.Root>
  )
}
