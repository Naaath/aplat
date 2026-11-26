// The canvas as the flows reach it: a box by its accessible name, a view that has stopped moving, a drag.
import { expect, type Page } from '@playwright/test'

export const box = (page: Page, name: string) => page.getByRole('group', { name: new RegExp(`^${name}`) })

/** Waits for the first framing to stop moving the view, so a box is where it is drawn. */
export const settled = (page: Page) =>
  expect
    .poll(async () => {
      const view = page.locator('.react-flow__viewport')
      const before = await view.getAttribute('style')
      await page.waitForTimeout(100)
      return before === (await view.getAttribute('style'))
    })
    .toBe(true)

/** Drags a box by (dx, dy) with the mouse, as the user does. */
export async function drag(page: Page, name: string, dx: number, dy: number) {
  await settled(page)
  const from = await box(page, name).boundingBox()
  if (!from) throw new Error(`${name} is not drawn`)
  const [x, y] = [from.x + from.width / 2, from.y + from.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 5 })
  await page.mouse.move(x + dx, y + dy, { steps: 5 })
  await page.mouse.up()
}
