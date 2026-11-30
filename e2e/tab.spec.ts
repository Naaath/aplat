// Tab follows the ranking: from the top bar into the first fork to decide, wherever it is drawn, then to the next.
import { expect, test, type Page } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { settled } from './page.ts'

// A full binary tree of 15 forks, f1 the root, fi -> f2i, f2i+1; f8..f15 lead to 16 outcomes. f9, drawn lowest in
// its column, out of view at load, is irreversible: ranked first.
const TREE: unknown[] = []
for (let o = 1; o <= 16; o++) TREE.push({ type: 'create', id: `o${o}`, item: outcome(`Outcome ${o}`) })
for (let i = 15; i >= 1; i--) {
  const [yes, no] = i >= 8 ? [`o${2 * (i - 8) + 1}`, `o${2 * (i - 8) + 2}`] : [`f${2 * i}`, `f${2 * i + 1}`]
  const fields = i === 9 ? { irreversible: true, premortem: 'We could not take it back' } : {}
  TREE.push({ type: 'create', id: `f${i}`, item: fork(`Question ${i}?`, yes, no, fields) })
}

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)

const focused = (page: Page) =>
  page.evaluate(() => ({
    node: document.activeElement?.closest('.react-flow__node')?.getAttribute('data-id') ?? null,
    isNode: document.activeElement?.matches('.react-flow__node') ?? false,
    inCanvas: !!document.activeElement?.closest('main[aria-label="Canvas"]'),
  }))

/** Presses Tab until the focus lands on a box, not one of its buttons. */
async function nextBox(page: Page, tries = 6): Promise<string | null> {
  if (tries === 0) return null
  await page.keyboard.press('Tab')
  const at = await focused(page)
  return at.isNode ? at.node : nextBox(page, tries - 1)
}

/** Presses Tab until the focus leaves the box it is in. */
async function leaveBox(page: Page, box: string | null, tries = 4): Promise<void> {
  if (tries === 0 || (await focused(page)).node !== box) return
  await page.keyboard.press('Tab')
  return leaveBox(page, box, tries - 1)
}

test('Tab goes from Done to the first fork to decide and shows it, then to the next one once it is decided', async ({
  page,
}) => {
  const owner = agent()
  try {
    // A window short enough that f9, low in its column, starts out of view whatever the opening view frames.
    await page.setViewportSize({ width: 1440, height: 360 })
    await page.goto(owner.start('Tabs', TREE))
    await settled(page)
    await expect(node(page, 'f9')).not.toBeInViewport()

    await page.getByRole('button', { name: /^Done/ }).focus()
    expect(await nextBox(page)).toBe('f9')
    await expect(node(page, 'f9')).toBeInViewport()
    const second = await page.evaluate(() => document.querySelectorAll('.react-flow__node')[1]?.getAttribute('data-id'))

    await page.keyboard.press('2')
    await page.getByRole('button', { name: 'Decide “No”', exact: true }).press('Enter')
    await expect(node(page, 'f9')).toHaveAccessibleName(/decided: No/)
    await expect.poll(async () => (await focused(page)).node).toBe('f9')
    // The decided fork keeps its place while the focus walks the canvas, so the second in the ranking comes next.
    expect(await nextBox(page)).toBe(second)
    await expect(node(page, String(second))).toBeInViewport()
  } finally {
    owner.stop()
  }
})

test('Tab after the last box leaves the canvas', async ({ page }) => {
  const owner = agent()
  try {
    // The whole tree in view, so no cue of a box out of view comes after the last box.
    await page.setViewportSize({ width: 2600, height: 1800 })
    await page.goto(owner.start('Tabs', TREE))
    await settled(page)
    await page.locator('.react-flow__node').last().focus()
    const last = await page.evaluate(() => document.activeElement?.getAttribute('data-id'))
    // Past the last box's own buttons, the focus leaves the canvas.
    await leaveBox(page, last ?? null)
    expect((await focused(page)).inCanvas).toBe(false)
  } finally {
    owner.stop()
  }
})
