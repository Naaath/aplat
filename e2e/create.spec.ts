// Creating boxes: a tool of the toolbar, its key, or the canvas's menu creates a box where the user clicks and opens its
// text for writing; the key of a note or a danger hangs it on the selected box.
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
    const first = await box(page, `Fork: ${F1}`).boundingBox()
    await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: /^Fork/ }).click()
    await page.mouse.click(first?.x ?? 0, (first?.y ?? 0) + 350)
    await page.getByRole('textbox', { name: 'Text of “New question?”' }).fill('Do we hire a courier?')
    await page.keyboard.press('Enter')
    await expect(box(page, 'Fork: Do we hire a courier?')).toBeVisible()
    await expect.poll(() => fields(items().f3).text).toBe('Do we hire a courier?')

    await box(page, `Fork: ${F1}`).click()
    await page.keyboard.press('n')
    await page.getByRole('textbox', { name: 'Text of the new box' }).fill('Two funders out of five publish one.')
    await page.keyboard.press('Enter')
    await expect
      .poll(() => Object.values(items()).find((one) => fields(one).kind === 'note'))
      .toMatchObject({ kind: 'note', on: 'f1', text: 'Two funders out of five publish one.' })

    await page.getByRole('main', { name: 'Canvas' }).click({ button: 'right', position: { x: 60, y: 120 } })
    await page.getByRole('menuitem', { name: 'New outcome here' }).click()
    await page.getByRole('textbox', { name: 'Text of the new box' }).fill('Neither')
    await page.keyboard.press('Enter')
    await expect.poll(() => Object.values(items()).find((one) => fields(one).text === 'Neither')).toBeDefined()
  } finally {
    owner.stop()
  }
})

test('at a distance, a new note still opens its text: the view comes close to it, and typing writes, never creates', async ({
  page,
}) => {
  const owner = agent()
  const items = () => fields(fields(owner.aplat(['show', 'filing']).json.subject).items)
  // A chain of forks too wide for the window, so the opening view is at the outline, where notes fold into counts.
  const chain = [1, 2, 3, 4, 5, 6].map((n) => ({
    type: 'create',
    id: `f${n}`,
    item: fork(`Question number ${n}?`, n < 6 ? `f${n + 1}` : 'o1', 'o1'),
  }))
  try {
    await page.goto(
      owner.start('Create', [{ type: 'create', id: 'o1', item: outcome('API filing') }, ...chain.toReversed()]),
    )
    await settled(page)
    const canvas = page.getByRole('main', { name: 'Canvas' })
    await expect(canvas).toHaveAttribute('data-detail', 'outline')
    await box(page, 'Fork: Question number 1').click()
    await page.keyboard.press('n')
    const text = page.getByRole('textbox', { name: 'Text of the new box' })
    await expect(text).toBeFocused()
    await page.keyboard.type('Nine funders do not answer')
    await page.keyboard.press('Enter')
    await expect
      .poll(() => fields(items().n7))
      .toMatchObject({ kind: 'note', on: 'f1', text: 'Nine funders do not answer' })
    expect(Object.keys(items()).filter((id) => id.startsWith('n'))).toEqual(['n7'])
  } finally {
    owner.stop()
  }
})
