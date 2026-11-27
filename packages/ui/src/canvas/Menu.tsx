// The context menu: a right click, or the menu key, on a box or on the canvas offers the commands of the table that
// apply there, each with its keys. Radix gives it its keyboard and its focus (docs/sources.md).
import { parseId, type Id } from '@aplat/engine'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { useState, type ReactNode } from 'react'
import { menuFor } from '../commands/table.ts'
import { MENU } from '../commands/words.ts'
import { useSync } from '../sync/page.ts'
import styles from './canvas.module.css'

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** The box under the pointer when the menu opens, by its node; none on the canvas itself. */
const boxAt = (target: EventTarget | null): Id | null => {
  const node = target instanceof Element ? target.closest('.react-flow__node') : null
  return node ? parseId(node.getAttribute('data-id') ?? '') : null
}

export function Menu({ children, select }: { children: ReactNode; select: (id: Id) => void }) {
  const [box, setBox] = useState<Id | null>(null)
  const stopped = useSync((state) => state.link === 'stopped')
  const display = useSync((state) => state.display)
  const items = menuFor({ box, self: true }, display)
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        asChild
        onContextMenu={(event) => {
          const at = boxAt(event.target)
          setBox(at)
          if (at) select(at)
        }}
      >
        {children}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={styles.menu} aria-label={MENU.title}>
          {items.map(({ command, label }) => (
            <ContextMenu.Item
              key={label}
              className={styles.item}
              disabled={stopped && command.writes === true}
              onSelect={() => command.run({ box, self: true })}
            >
              {label}
              {command.keys[0] && <kbd>{MENU.keys(command.keys[0], mac)}</kbd>}
            </ContextMenu.Item>
          ))}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}
