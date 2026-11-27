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
    await expect(verdict.getByRole('listitem').filter({ hasText: /^API filing$/ })).toBeVisible()
    await expect(verdict.getByRole('listitem').filter({ hasText: /^Batch filing$/ })).toBeVisible()
    await expect(verdict).toContainText(`${F2} Yes · Pre-mortem: The vendor raised its prices a year on`)
    // The dangers still in play, each with the box it sits on; the one on a rejected box is left out.
    await expect(verdict).toContainText('1 danger still in play:')
    await expect(verdict.getByRole('listitem').filter({ hasText: 'The API may be rate limited' })).toHaveText(
      'The API may be rate limited, on “API filing”',
    )
    await expect(verdict).not.toContainText('The portal changes each spring')
    // Said with the decision that completes the subject, politely: the panel takes no focus.
    await expect(page.getByRole('status').filter({ hasText: 'Everything is decided' })).toHaveText(
      `Decided “${F2}”: Yes. 1 outcome rejected. Everything is decided: 2 outcomes still possible.`,
    )
    await expect(verdict).toContainText('Filing in other countries: revisit when the first foreign funder signs')

    await verdict.getByRole('button', { name: 'Close the verdict' }).click()
    await expect(verdict).toHaveCount(0)
    await page.getByRole('button', { name: `Reopen “${F1}”` }).click()
    await page.getByRole('button', { name: `Decide “No” on “${F1}”` }).click()
    await expect(verdict).toContainText('Outcome: Manual filing on the portal')
    await expect(page.getByRole('status').filter({ hasText: 'Everything is decided' })).toContainText(
      'Everything is decided: Manual filing on the portal.',
    )
  } finally {
    owner.stop()
  }
})

test('the verdict copies as it reads, to paste into a note or a message', async ({ browser }) => {
  const owner = agent()
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  try {
    const page = await context.newPage()
    await page.goto(
      owner.start('Verdict', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o3', item: outcome('Manual filing on the portal') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o3') },
      ]),
    )
    await settled(page)
    await page.getByRole('button', { name: `Decide “No” on “${F1}”` }).click()
    const verdict = page.getByRole('region', { name: 'Everything is decided' })
    await verdict.getByRole('button', { name: 'Copy the verdict' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'copied' })).toHaveText('The verdict is copied.')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      'Everything is decided\nOutcome: Manual filing on the portal',
    )
  } finally {
    await context.close()
    owner.stop()
  }
})

test('the verdict and the inspector of the fork just decided show side by side, neither over the other', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Verdict', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2', { recommended: 0 }) },
        { type: 'create', id: 'n1', item: { kind: 'note', text: 'Three funders out of four file by API', on: 'f1' } },
        { type: 'create', id: 'd1', item: { kind: 'danger', text: 'The API may be rate limited', on: 'o1' } },
        {
          type: 'set',
          path: 'framing.later',
          value: [{ text: 'Filing in other countries', revisitWhen: 'the first foreign funder signs' }],
        },
      ]),
    )
    await settled(page)
    await page.getByRole('button', { name: `Decide “Yes” on “${F1}”` }).click()
    const verdict = page.getByRole('region', { name: 'Everything is decided' })
    const inspector = page.getByRole('complementary', { name: 'Selected box' })
    await expect(verdict).toBeVisible()
    await expect(inspector).toBeVisible()
    const [a, b] = [await verdict.boundingBox(), await inspector.boundingBox()]
    if (!a || !b) throw new Error('the verdict or the inspector is not drawn')
    const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
    expect(apart).toBe(true)
  } finally {
    owner.stop()
  }
})
