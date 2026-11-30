// The context menu: a right click, or the menu key, on a box or on the canvas offers the commands of the table that
// apply there, each with its keys. Radix gives it its keyboard and its focus (docs/sources.md).
import { parseId, type BranchIndex, type Id, type Point } from '@aplat/engine'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { Fragment, useState, type ReactNode } from 'react'
import { menuFor, menuForBranch } from '../commands/table.ts'
import { useGestures } from '../commands/gestures.ts'
import { view } from '../commands/view.ts'
import { MENU } from '../commands/words.ts'
import { useSync } from '../sync/page.ts'
import styles from './canvas.module.css'
import { kindOf } from './words.ts'

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** The box under the pointer when the menu opens, by its node; none on the canvas itself. */
const boxAt = (target: EventTarget | null): Id | null => {
  const node = target instanceof Element ? target.closest('.react-flow__node') : null
  return node ? parseId(node.getAttribute('data-id') ?? '') : null
}

/** The branch whose label the menu opens on, if it does. */
const branchAt = (target: EventTarget | null): BranchIndex | null => {
  const raw = target instanceof Element ? target.closest('[data-branch]')?.getAttribute('data-branch') : null
  return raw === '0' ? 0 : raw === '1' ? 1 : null
}

export function Menu({ children, select }: { children: ReactNode; select: (id: Id) => void }) {
  const [box, setBox] = useState<Id | null>(null)
  const [point, setPoint] = useState<Point>({ x: 0, y: 0 })
  const stopped = useSync((state) => state.link === 'stopped')
  const display = useSync((state) => state.display)
  const [branch, setBranch] = useState<BranchIndex | null>(null)
  const selection = useGestures((state) => state.selection)
  const item = box ? display.items[box] : undefined
  const items = branch === null ? menuFor({ box, self: true }, display) : menuForBranch(branch, item)
  const title =
    branch !== null && item?.kind === 'fork'
      ? MENU.branch(item.branches[branch].label)
      : !item
        ? MENU.canvas
        : selection.length > 1
          ? MENU.selection(selection.length)
          : kindOf(item)
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        asChild
        onContextMenu={(event) => {
          const at = boxAt(event.target)
          setBox(at)
          setBranch(branchAt(event.target))
          setPoint(view.toCanvas(event.clientX, event.clientY))
          // A box of the selection keeps it whole: the menu then acts on the selection.
          if (at && !selection.includes(at)) select(at)
        }}
      >
        {children}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          className={styles.menu}
          aria-label={MENU.title}
          // A command takes the focus where it acts, a text opened for writing among them: the menu leaves it there.
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <ContextMenu.Label className={styles.menuTitle}>{title}</ContextMenu.Label>
          {items.map(({ command, label }, index) => (
            <Fragment key={label}>
              {index > 0 && items[index - 1]?.command.group !== command.group && (
                <ContextMenu.Separator className={styles.separator} />
              )}
              <ContextMenu.Item
                className={styles.item}
                disabled={stopped && command.writes === true}
                onSelect={() => command.run({ box, self: true, at: point })}
              >
                {label}
                {command.keys[0] && <kbd>{MENU.keys(command.keys[0], mac)}</kbd>}
              </ContextMenu.Item>
            </Fragment>
          ))}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}
