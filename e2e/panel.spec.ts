// The ranked list beside the canvas: the open forks in the order to decide them, each decided from its own row, as a
// keyboard or screen reader user decides without finding the fork on the canvas.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does the filing leave without a manual step?'
const F2 = 'Does every funder have an API?'
const F3 = 'Do we sign the vendor contract now?'
const SUBJECT = [
  { type: 'create', id: 'o1', item: outcome('API filing') },
  { type: 'create', id: 'o2', item: outcome('Batch filing') },
  { type: 'create', id: 'o3', item: outcome('Manual filing on the portal') },
  { type: 'create', id: 'f2', item: fork(F2, 'o1', 'o2', { recommended: 0 }) },
  {
    type: 'create',
    id: 'f3',
    item: fork(F3, 'o3', 'o2', {
      irreversible: true,
      premortem: 'Prices rose a year on',
      opposite: 'Signing now wins if vendor seats sell out',
      tripwire: 'Revisit if renewal jumps more than 20%',
    }),
  },
  { type: 'create', id: 'f1', item: fork(F1, 'f2', 'f3') },
]

test('the list ranks the open forks with why, and a row decides its fork, an irreversible one after its pre-mortem', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Panel', SUBJECT))
    await settled(page)
    const list = page.getByRole('navigation', { name: /To decide/ })
    const rows = list.getByRole('listitem')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toContainText(F1)
    await expect(rows.nth(1)).toContainText(F2)
    await expect(rows.nth(2)).toContainText(F3)
    await expect(rows.nth(2)).toContainText('irreversible')

    await rows.nth(2).getByRole('group').getByRole('button', { name: 'Yes', exact: true }).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText('Prices rose a year on')
    await expect(confirm).toContainText('Signing now wins if vendor seats sell out')
    await expect(confirm).toContainText('Revisit if renewal jumps more than 20%')
    await confirm.getByRole('button', { name: /Cancel/ }).click()
    await expect(box(page, `Fork: ${F3}`)).not.toHaveAccessibleName(/decided/)

    await rows.nth(0).getByRole('group').getByRole('button', { name: 'Yes', exact: true }).click()
    await expect(box(page, `Fork: ${F1}`)).toHaveAccessibleName(/decided: Yes/)
    await expect(rows).toHaveCount(1)
    await expect(rows.nth(0)).toContainText(F2)

    await rows
      .nth(0)
      .getByRole('button', { name: `Show “${F2}” on the canvas` })
      .click()
    await expect(box(page, `Fork: ${F2}`)).toBeFocused()
  } finally {
    owner.stop()
  }
})

test('the keyboard stays in the list: a row decided gives the focus to the next one, Esc on its dialog back to it', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Panel', SUBJECT))
    await settled(page)
    const rows = page.getByRole('navigation', { name: /To decide/ }).getByRole('listitem')
    await expect(rows.nth(2)).toContainText(F3)
    // An irreversible row says it once.
    await expect(rows.nth(2).locator('small')).toHaveText('irreversible · no recommendation')

    const yes = rows.nth(2).getByRole('group').getByRole('button', { name: 'Yes', exact: true })
    await yes.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('alertdialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('alertdialog')).toBeHidden()
    await expect(yes).toBeFocused()

    // Deciding the first row leaves one: the focus goes to the row now in its place, the last.
    const first = rows.nth(0).getByRole('group').getByRole('button', { name: 'Yes', exact: true })
    await first.focus()
    await page.keyboard.press('Enter')
    await expect(rows).toHaveCount(1)
    await expect(rows.nth(0).getByRole('button', { name: /^Show/ })).toBeFocused()
  } finally {
    owner.stop()
  }
})
