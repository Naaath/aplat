// The verdict: once every live fork the user decides is decided, the canvas says what that leaves.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { settled } from './page.ts'

const F1 = 'Do we file through the funders?'
const F2 = 'Do we sign the vendor contract now?'
const W1 = 'Will the funder open its API?'

test('deciding the last fork shows the verdict; Close hides it until the subject changes again', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Verdict', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'o3', item: outcome('Manual filing on the portal') },
        { type: 'create', id: 'w1', item: fork(W1, 'o1', 'o2', { decidedBy: 'world' }) },
        {
          type: 'create',
          id: 'f2',
          item: fork(F2, 'w1', 'o3', { irreversible: true, premortem: 'The vendor raised its prices a year on' }),
        },
        { type: 'create', id: 'f1', item: fork(F1, 'f2', 'o3') },
        { type: 'create', id: 'd1', item: { kind: 'danger', text: 'The API may be rate limited', on: 'o1' } },
        { type: 'create', id: 'd2', item: { kind: 'danger', text: 'The portal changes each spring', on: 'o3' } },
        {
          type: 'set',
          path: 'framing.later',
          value: [{ text: 'Filing in other countries', revisitWhen: 'the first foreign funder signs' }],
        },
      ]),
    )
    await settled(page)
    const verdict = page.getByRole('region', { name: 'Everything is decided' })
    await page.getByRole('button', { name: `Decide “Yes” on “${F1}”` }).click()
    await expect(verdict).toHaveCount(0)

    await page.getByRole('button', { name: `Decide “Yes” on “${F2}”` }).click()
    await page.getByRole('button', { name: 'Decide “Yes”', exact: true }).click()
    await expect(verdict).toBeVisible()
    await expect(verdict).toContainText(`2 outcomes still possible, as the world decides “${W1}”`)
    await expect(verdict.getByRole('listitem').filter({ hasText: 'API filing' })).toBeVisible()
    await expect(verdict.getByRole('listitem').filter({ hasText: 'Batch filing' })).toBeVisible()
    await expect(verdict).toContainText(`${F2} Yes · Pre-mortem: The vendor raised its prices a year on`)
    await expect(verdict).toContainText('1 danger still in play')
    await expect(verdict).toContainText('Filing in other countries: revisit when the first foreign funder signs')

    await verdict.getByRole('button', { name: 'Close the verdict' }).click()
    await expect(verdict).toHaveCount(0)
    await page.getByRole('button', { name: `Reopen “${F1}”` }).click()
    await page.getByRole('button', { name: `Decide “No” on “${F1}”` }).click()
    await expect(verdict).toContainText('Outcome: Manual filing on the portal')
  } finally {
    owner.stop()
  }
})
