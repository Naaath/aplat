// The projection: hovering or focusing a branch the user can decide shows what deciding it would reject.
import { expect, test, type Locator } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does the filing leave without a manual step?'
const F2 = 'Does every funder have an API?'
const F3 = 'Do we sign the vendor contract now?'

const opacity = (target: Locator) => target.evaluate((el) => Number(getComputedStyle(el).opacity))

test('a branch shows what deciding it would reject, by mouse and by keyboard, and leaving restores', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Projection', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'o3', item: outcome('Manual filing on the portal') },
        { type: 'create', id: 'f2', item: fork(F2, 'o1', 'o2') },
        { type: 'create', id: 'f3', item: fork(F3, 'o3', 'o2') },
        { type: 'create', id: 'f1', item: fork(F1, 'f2', 'f3') },
      ]),
    )
    await settled(page)
    const line = page.getByRole('status').filter({ hasText: 'If “' })
    const no = page.getByRole('button', { name: `Decide “No” on “${F1}”` })

    await no.hover()
    await expect(line).toHaveText('If “No”: 1 fork and 1 outcome fall, 2 outcomes left')
    // What would fall recedes further than what is rejected; the rest stays as it is.
    await expect.poll(() => opacity(box(page, `Fork: ${F2}`))).toBeLessThan(0.5)
    await expect.poll(() => opacity(box(page, 'Outcome: API filing'))).toBeLessThan(0.5)
    expect(await opacity(box(page, 'Outcome: Batch filing'))).toBe(1)
    expect(await opacity(box(page, `Fork: ${F3}`))).toBe(1)

    await page.mouse.move(5, 5)
    await expect(line).toHaveCount(0)
    await expect.poll(() => opacity(box(page, `Fork: ${F2}`))).toBe(1)

    await page.getByRole('button', { name: `Decide “No” on “${F2}”` }).focus()
    await expect(line).toHaveText('If “No”: 1 outcome falls, 2 outcomes left')
    await page.getByRole('button', { name: `Decide “No” on “${F2}”` }).press('Enter')
    // The branch now chosen projects nothing.
    await expect(line).toHaveCount(0)
  } finally {
    owner.stop()
  }
})

test('a branch that keeps the focus keeps its projection when the pointer passes over another and leaves', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Projection', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'o3', item: outcome('Manual filing on the portal') },
        { type: 'create', id: 'f2', item: fork(F2, 'o1', 'o2') },
        { type: 'create', id: 'f3', item: fork(F3, 'o3', 'o2') },
        { type: 'create', id: 'f1', item: fork(F1, 'f2', 'f3') },
      ]),
    )
    await settled(page)
    const line = page.getByRole('status').filter({ hasText: 'If “' })
    const no = page.getByRole('button', { name: `Decide “No” on “${F1}”` })
    await no.focus()
    await no.hover()
    await page.mouse.move(5, 5)
    await expect(line).toHaveText('If “No”: 1 fork and 1 outcome fall, 2 outcomes left')
    await page.getByRole('button', { name: `Decide “No” on “${F2}”` }).hover()
    await expect(line).toHaveText('If “No”: 1 outcome falls, 2 outcomes left')
    await page.mouse.move(5, 5)
    await expect(line).toHaveText('If “No”: 1 fork and 1 outcome fall, 2 outcomes left')
  } finally {
    owner.stop()
  }
})
