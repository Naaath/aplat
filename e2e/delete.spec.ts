// Deleting a box: Delete on a focused box, or its menu; its notes and dangers go with it, and an undo brings it back.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does every funder have an API?'
const NOTE = 'Two funders out of five publish an API.'

test('Delete removes a focused box with its note, an undo brings both back, and the menu deletes too', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Delete', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2') },
        { type: 'create', id: 'n1', item: { kind: 'note', text: NOTE, on: 'o1' } },
      ]),
    )
    await settled(page)
    await box(page, 'Outcome: API filing').focus()
    await page.keyboard.press('Delete')
    await expect(box(page, 'Outcome: API filing')).toHaveCount(0)
    await expect(box(page, `Note: ${NOTE}`)).toHaveCount(0)
    await expect(page.getByRole('status').filter({ hasText: 'Deleted' })).toHaveText(
      'Deleted “API filing”. Undo brings it back.',
    )
    // The branch that led there now leads nowhere, and its fork says so.
    await expect(box(page, `Fork: ${F1}`)).toHaveAccessibleName(/1 warning/)

    await page.keyboard.press('ControlOrMeta+z')
    await expect(box(page, 'Outcome: API filing')).toBeVisible()
    await expect(box(page, `Note: ${NOTE}`)).toBeAttached()

    await box(page, 'Outcome: Batch filing').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(box(page, 'Outcome: Batch filing')).toHaveCount(0)
  } finally {
    owner.stop()
  }
})
