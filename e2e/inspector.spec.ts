// The sheet edits the selected box from the keyboard: a fork's labels, its recommendation, who decides it,
// whether it is irreversible and its pre-mortem, each kept by the owner as the user leaves the field.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does every funder have an API?'
const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}

test('the inspector renames a branch, recommends one, marks the fork irreversible with its pre-mortem, then hands it to the world', async ({
  page,
}) => {
  const owner = agent()
  const f1 = () => fields(fields(fields(owner.aplat(['show', 'filing']).json.subject).items).f1)
  try {
    await page.goto(
      owner.start('Inspector', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2') },
      ]),
    )
    await settled(page)
    await box(page, `Fork: ${F1}`).click()
    const inspector = page.getByRole('complementary', { name: 'Selected box' })
    await inspector.getByLabel('Branch 1', { exact: true }).fill('Every funder does')
    await inspector.getByLabel('Branch 1', { exact: true }).press('Tab')
    await expect
      .poll(() => f1().branches)
      .toEqual([
        { label: 'Every funder does', to: 'o1' },
        { label: 'No', to: 'o2' },
      ])

    await inspector.getByRole('group', { name: 'Recommended' }).getByRole('button', { name: 'No', exact: true }).click()
    await expect.poll(() => f1().recommended).toBe(1)

    await inspector.getByLabel('Irreversible: hard to undo').check()
    await expect.poll(() => f1().irreversible).toBe(true)
    await inspector.getByLabel('Pre-mortem').fill('A year on, the API changed under us.')
    await inspector.getByLabel('Pre-mortem').blur()
    await expect.poll(() => f1().premortem).toBe('A year on, the API changed under us.')

    await inspector.getByRole('button', { name: 'The world' }).click()
    await expect.poll(() => f1()).toMatchObject({ decidedBy: 'world', recommended: null })
    await expect(box(page, `World fork: ${F1}`)).toBeVisible()
  } finally {
    owner.stop()
  }
})

test('from the keyboard, the inspector points a branch at a box and moves a note; a loop is refused, named by its text', async ({
  page,
}) => {
  const F2 = 'Is the API stable?'
  const owner = agent()
  const items = () => fields(fields(owner.aplat(['show', 'filing']).json.subject).items)
  try {
    await page.goto(
      owner.start('Inspector', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f2', item: fork(F2, 'o1', null) },
        { type: 'create', id: 'f1', item: fork(F1, 'f2', 'o2') },
        { type: 'create', id: 'n1', item: { kind: 'note', text: 'Checked in March.', on: 'f2' } },
      ]),
    )
    await settled(page)
    const inspector = page.getByRole('complementary', { name: 'Selected box' })
    await box(page, `Fork: ${F2}`).focus()
    await inspector.getByLabel('Branch 2 leads to').selectOption({ label: 'Batch filing' })
    await expect
      .poll(() => fields(items().f2).branches)
      .toEqual([
        { label: 'Yes', to: 'o1' },
        { label: 'No', to: 'o2' },
      ])

    await inspector.getByLabel('Branch 1 leads to').selectOption({ label: F1 })
    const alert = page.getByRole('alert')
    await expect(alert).toContainText(`“${F2}” would lead back to a box before it`)
    await expect(alert).not.toContainText(/\bf\d\b/)

    await page.getByRole('tab', { name: 'Layers' }).click()
    await page.getByRole('navigation', { name: 'Layers' }).getByRole('button', { name: 'Checked in March.' }).click()
    await inspector.getByLabel('Attached to').selectOption({ label: F1 })
    await expect.poll(() => fields(items().n1).on).toBe('f1')
  } finally {
    owner.stop()
  }
})

test('blanking the pre-mortem of a decided irreversible fork is refused out loud, and the field shows it still', async ({
  page,
}) => {
  const PREMORTEM = 'A year on, the API changed under us.'
  const owner = agent()
  const f1 = () => fields(fields(fields(owner.aplat(['show', 'filing']).json.subject).items).f1)
  try {
    await page.goto(
      owner.start('Inspector', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2', { irreversible: true, premortem: PREMORTEM }) },
      ]),
    )
    await settled(page)
    await box(page, `Fork: ${F1}`).focus()
    await page.keyboard.press('1')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Decide “Yes”' }).click()
    await expect.poll(() => f1().chosen).toBe(0)

    await box(page, `Fork: ${F1}`).click()
    const premortem = page.getByRole('complementary', { name: 'Selected box' }).getByLabel('Pre-mortem')
    await premortem.fill('')
    await premortem.blur()
    await expect(page.getByRole('alert')).toContainText(
      `“${F1}” is decided, and a decided irreversible fork needs a pre-mortem`,
    )
    await expect(premortem).toHaveValue(PREMORTEM)
    expect(f1().premortem).toBe(PREMORTEM)
  } finally {
    owner.stop()
  }
})
