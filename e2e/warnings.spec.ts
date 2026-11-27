// The engine's warnings on their boxes: a structural flaw shows where it is, and leaves once the agent fixes it.
import process from 'node:process'
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does every funder have an API?'

test('a branch that leads nowhere is flagged on its fork until the agent connects it', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Warnings', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Manual filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', null) },
      ]),
    )
    const question = box(page, `Fork: ${F1}`)
    const manual = box(page, 'Outcome: Manual filing')
    // A screen reader hears the count with the box and the words once, on the marker.
    await expect(question).toHaveAccessibleName(/, 1 warning$/)
    await expect(manual).toHaveAccessibleName(/, 1 warning$/)
    await expect(question.getByRole('button', { name: '1 warning' })).toHaveAccessibleDescription(
      '“No” leads nowhere yet',
    )
    await expect(manual.getByRole('button', { name: '1 warning' })).toHaveAccessibleDescription('No branch leads here')

    // The marker says how many; its words show on hover, and on keyboard focus.
    const marker = question.getByRole('button', { name: '1 warning' })
    await settled(page)
    await marker.hover()
    await expect(question.getByText('“No” leads nowhere yet')).toBeVisible()
    if (process.env.APLAT_SCREENSHOT) await page.screenshot({ path: process.env.APLAT_SCREENSHOT })
    await page.mouse.move(0, 0)
    await expect(question.getByText('“No” leads nowhere yet')).toBeHidden()
    await marker.focus()
    await expect(question.getByText('“No” leads nowhere yet')).toBeVisible()

    expect(owner.apply([{ type: 'connect', fork: 'f1', branch: 1, to: 'o2' }]).code).toBe(0)
    await expect(question.getByRole('button', { name: /warning/ })).toHaveCount(0)
    await expect(question).not.toHaveAccessibleName(/warning/)
    await expect(manual).not.toHaveAccessibleName(/warning/)
  } finally {
    owner.stop()
  }
})
