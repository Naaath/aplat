// The canvas as the user looks at it: legible when framed, and never moved by the agent.
import { expect, test, type Page } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'

/** A subject too wide to show whole at a legible zoom: eight forks in a row, each with an outcome below. */
const SUBJECT = [
  ...Array.from({ length: 9 }, (_, i) => ({
    type: 'create',
    id: `o${i + 1}`,
    item: outcome(i === 8 ? 'Arrive' : `Stop at step ${i + 1}`),
  })),
  // From the last fork back, so each one's target exists when it is created.
  ...Array.from({ length: 8 }, (_, i) => 8 - i).map((n) => ({
    type: 'create',
    id: `f${n}`,
    item: fork(`Go on past step ${n}?`, n === 8 ? 'o9' : `f${n + 1}`, `o${n}`),
  })),
]

const zoom = (page: Page) =>
  page.locator('.react-flow__viewport').evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a)
const box = (page: Page, name: string) => page.getByRole('group', { name: new RegExp(`^${name}`) })

test('framing a subject too wide to show whole stops where fork text is still 12 px on screen', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Deep subject', SUBJECT))
    const first = box(page, 'Fork: Go on past step 1')
    await expect(first).toBeInViewport()
    const size = await first
      .locator('span')
      .first()
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize))
    expect(size * (await zoom(page))).toBeGreaterThanOrEqual(11.99)
  } finally {
    owner.stop()
  }
})

test('an agent change arrives without moving the view, the selection or a box', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Automatic filing', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Manual filing') },
        { type: 'create', id: 'f1', item: fork('Does every funder have an API?', 'o1', 'o2') },
      ]),
    )
    const f1 = box(page, 'Fork: Does every funder have an API?')
    await f1.click()
    const view = await page.locator('.react-flow__viewport').getAttribute('style')
    const where = await Promise.all([f1, box(page, 'Outcome: API filing')].map((one) => one.boundingBox()))

    expect(
      owner.apply([
        { type: 'create', id: 'o3', item: outcome('Batch filing') },
        { type: 'set', path: 'o2.text', value: 'Manual filing on the portal' },
      ]).code,
    ).toBe(0)
    await expect(box(page, 'Outcome: Batch filing')).toBeVisible()
    await expect(box(page, 'Outcome: Manual filing on the portal')).toBeVisible()
    expect(await page.locator('.react-flow__viewport').getAttribute('style')).toBe(view)
    expect(await Promise.all([f1, box(page, 'Outcome: API filing')].map((one) => one.boundingBox()))).toEqual(where)
    await expect(page.locator('.react-flow__node.selected')).toHaveAttribute('data-id', 'f1')
  } finally {
    owner.stop()
  }
})
