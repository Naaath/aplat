// The sheet while nothing is selected: the subject's title and its terms, changed by the user and kept by the owner.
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
    const sheet = page.getByRole('complementary', { name: 'Framing' })
    await sheet.getByLabel('Title', { exact: true }).fill('Automatic filing')
    await sheet.getByLabel('Destination: what the subject aims at').fill('The file reaches the funder untouched')
    await sheet.getByLabel('Given, one per line').fill('E-signature is in place\nThree funders')
    await sheet.getByRole('button', { name: 'Add what waits' }).click()
    // The new line is empty, its hint only shown: no word of the page enters the subject.
    const waits = sheet.getByLabel('Waits', { exact: true })
    await expect(waits).toBeFocused()
    await expect(waits).toHaveValue('')
    await expect(waits).toHaveAttribute('placeholder', /./)
    await expect.poll(() => subject().title).toBe('Automatic filing')
    expect(fields(subject().framing).later).toEqual([])
    await waits.fill('Funders without an API')
    await sheet.getByLabel('Revisit when').fill('we meet one')
    await sheet.getByLabel('Revisit when').blur()
    await expect(page).toHaveTitle('Automatic filing · Aplat')
    await expect
      .poll(() => fields(subject().framing))
      .toMatchObject({
        destination: 'The file reaches the funder untouched',
        given: ['E-signature is in place', 'Three funders'],
        later: [{ text: 'Funders without an API', revisitWhen: 'we meet one' }],
      })
    await page.locator('.react-flow__node-fork').click()
    await page.getByRole('button', { name: /^[0-9]+ %$/ }).click()
    await settled(page)
    await page.getByRole('button', { name: 'Destination: The file reaches the funder untouched' }).click()
    await expect(sheet.getByLabel('Destination: what the subject aims at')).toBeFocused()
  } finally {
    owner.stop()
  }
})
