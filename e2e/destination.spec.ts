// The destination, anchored on the canvas: before the first fork, level with it, every path read against it.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does the filing leave without a manual step?'
const DESTINATION = 'The file reaches the funder without a manual step'

test('the destination is drawn before the first fork, level with it, and the opening view shows both', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Destination', [
        { type: 'set', path: 'framing.destination', value: DESTINATION },
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Manual filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2') },
      ]),
    )
    await settled(page)
    const anchored = page.getByRole('button', { name: `Destination: ${DESTINATION}` })
    await expect(anchored).toBeInViewport()
    const [goal, first] = await Promise.all([anchored.boundingBox(), box(page, `Fork: ${F1}`).boundingBox()])
    expect(goal && first && goal.x + goal.width < first.x).toBe(true)
    expect(
      Math.abs((goal?.y ?? 0) + (goal?.height ?? 0) / 2 - ((first?.y ?? 0) + (first?.height ?? 0) / 2)),
    ).toBeLessThan(2)
  } finally {
    owner.stop()
  }
})
