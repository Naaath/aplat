// Creating boxes: a tool of the toolbar, its key, or the canvas's menu creates a box where the user looks and opens its
// text for writing; a note or a danger hangs on the selected box.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does every funder have an API?'
const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}

test('the toolbar, a key and the canvas menu create a fork, a note on the selected box and an outcome, each written in place', async ({
  page,
}) => {
  const owner = agent()
  const items = () => fields(fields(owner.aplat(['show', 'filing']).json.subject).items)
  try {
    await page.goto(
      owner.start('Create', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2') },
      ]),
    )
    await settled(page)
    await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: /^Fork/ }).click()
    await page.getByRole('textbox', { name: 'Text of “New question?”' }).fill('Do we hire a courier?')
    await page.keyboard.press('Enter')
    await expect(box(page, 'Fork: Do we hire a courier?')).toBeVisible()
    await expect.poll(() => fields(items().f3).text).toBe('Do we hire a courier?')

    await box(page, `Fork: ${F1}`).click()
    await page.keyboard.press('n')
    await page.getByRole('textbox', { name: 'Text of “New note”' }).fill('Two funders out of five publish one.')
    await page.keyboard.press('Enter')
    await expect
      .poll(() => fields(items().n4))
      .toMatchObject({ kind: 'note', on: 'f1', text: 'Two funders out of five publish one.' })

    await page.getByRole('main', { name: 'Canvas' }).click({ button: 'right', position: { x: 600, y: 500 } })
    await page.getByRole('menuitem', { name: 'New outcome here' }).click()
    await page.getByRole('textbox', { name: 'Text of “New outcome”' }).press('Enter')
    await expect.poll(() => fields(items().o5).kind).toBe('outcome')
  } finally {
    owner.stop()
  }
})
