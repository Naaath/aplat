// The ranking: each open fork carries its place in the order to decide, the first says why it comes first, and a
// fork whose two branches lead to the same thing says it changes nothing.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does the filing leave without a manual step?'
const F2 = 'Does every funder have an API?'
const F3 = 'Do we sign the vendor contract now?'
const F4 = 'Do we batch nightly or weekly?'

test('each open fork shows its rank, the first why it is next, and a fork that changes nothing says so', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Ranking', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'o3', item: outcome('Manual filing on the portal') },
        { type: 'create', id: 'o4', item: outcome('Batch filing') },
        { type: 'create', id: 'f2', item: fork(F2, 'o1', 'o2') },
        { type: 'create', id: 'f4', item: fork(F4, 'o2', 'o4') },
        {
          type: 'create',
          id: 'f3',
          item: fork(F3, 'o3', 'f4', { irreversible: true, premortem: 'The vendor raised its prices a year on' }),
        },
        { type: 'create', id: 'f1', item: fork(F1, 'f2', 'f3') },
      ]),
    )
    await settled(page)
    await expect(box(page, `Fork: ${F3}`)).toHaveAccessibleName(/, rank 1, next: irreversible/)
    await expect(box(page, `Fork: ${F3}`).getByText('Next: irreversible')).toBeVisible()
    await expect(box(page, `Fork: ${F1}`)).toHaveAccessibleName(/, rank 2\b/)
    await expect(box(page, `Fork: ${F1}`).getByText('2', { exact: true })).toBeVisible()
    await expect(box(page, `Fork: ${F2}`)).toHaveAccessibleName(/, rank 3\b/)
    const same = box(page, `Fork: ${F4}`)
    await expect(same).toHaveAccessibleName(/, changes nothing: both branches lead to the same thing/)
    await expect(same.getByText('Changes nothing')).toHaveAttribute('title', 'Both branches lead to the same thing')

    await page.getByRole('button', { name: `Decide “No” on “${F3}”` }).click()
    await page.getByRole('button', { name: 'Decide “No”', exact: true }).click()
    await expect(box(page, `Fork: ${F1}`)).toHaveAccessibleName(/, rank 1, next: rejects 1 outcome whichever branch/)
    await expect(box(page, `Fork: ${F1}`).getByText('Next: rejects 1+ outcome')).toHaveAttribute(
      'title',
      'Next: rejects 1 outcome whichever branch',
    )
    await expect(box(page, `Fork: ${F3}`)).not.toHaveAccessibleName(/rank/)
  } finally {
    owner.stop()
  }
})
