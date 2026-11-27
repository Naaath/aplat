// The framing sheet: the subject's title and its terms, changed by the user and kept by the owner.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { settled } from './page.ts'

const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}

test('the framing sheet renames the subject, sets its destination, what is given and what waits', async ({ page }) => {
  const owner = agent()
  const subject = () => fields(owner.aplat(['show', 'filing']).json.subject)
  try {
    await page.goto(
      owner.start('Filing', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f1', item: fork('Does every funder have an API?', 'o1', 'o2') },
      ]),
    )
    await settled(page)
    await page.getByRole('button', { name: 'Framing' }).click()
    const sheet = page.getByRole('complementary', { name: 'Framing' })
    await sheet.getByLabel('Subject', { exact: true }).fill('Automatic filing')
    await sheet.getByLabel('Destination: what the subject aims at').fill('The file reaches the funder untouched')
    await sheet.getByLabel('Given, one per line').fill('E-signature is in place\nThree funders')
    await sheet.getByRole('button', { name: 'Add what waits' }).click()
    await expect.poll(() => subject().title).toBe('Automatic filing')
    await expect(page).toHaveTitle('Automatic filing · Aplat')
    await expect
      .poll(() => fields(subject().framing))
      .toMatchObject({
        destination: 'The file reaches the funder untouched',
        given: ['E-signature is in place', 'Three funders'],
        later: [{ text: 'Something to decide later', revisitWhen: 'the rest is decided' }],
      })
    await expect(page.getByRole('note', { name: 'Destination: The file reaches the funder untouched' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toBeHidden()
  } finally {
    owner.stop()
  }
})
