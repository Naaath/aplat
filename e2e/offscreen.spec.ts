// What lies past the canvas's edges is never silent: a cue on that edge counts it, the new boxes apart, and brings the
// nearest into view.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

test('an outcome the agent places off-screen shows a cue on that edge, and the cue brings it into view', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Off-screen', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f1', item: fork('Does every funder have an API?', 'o1', 'o2') },
      ]),
    )
    await settled(page)
    await page.getByRole('button', { name: /^Done/ }).click()
    expect(
      owner.apply([{ type: 'create', id: 'o3', item: { ...outcome('Courier filing'), at: { x: 6000, y: 0 } } }]).code,
    ).toBe(0)
    const far = box(page, 'Outcome: Courier filing')
    await expect(far).toBeAttached()
    await expect(far).not.toBeInViewport()

    const cue = page.getByRole('button', { name: '1 box to the right, 1 new: show the nearest' })
    await expect(cue).toHaveText('→ 1 box, 1 new')
    await cue.click()
    await expect(far).toBeInViewport()
    await expect(cue).toBeHidden()
  } finally {
    owner.stop()
  }
})
