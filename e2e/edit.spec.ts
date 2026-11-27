// Writing a box's text on the canvas: a double-click or Enter opens it in place, Enter keeps it, Escape drops it.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does every funder have an API?'
const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}

test('a double-click rewrites a fork in place, Enter on an outcome opens it, Escape drops, Enter on a branch still decides', async ({
  page,
}) => {
  const owner = agent()
  const text = (id: string) => fields(fields(fields(owner.aplat(['show', 'filing']).json.subject).items)[id]).text
  try {
    await page.goto(
      owner.start('Edit', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2') },
      ]),
    )
    await settled(page)
    await box(page, `Fork: ${F1}`).dblclick()
    const field = page.getByRole('textbox', { name: `Text of “${F1}”` })
    await expect(field).toBeFocused()
    await field.fill('Does each funder expose an API?')
    await field.press('Enter')
    await expect.poll(() => text('f1')).toBe('Does each funder expose an API?')
    await expect(box(page, 'Fork: Does each funder expose an API?')).toBeFocused()

    await box(page, 'Outcome: API filing').focus()
    await page.keyboard.press('Enter')
    await page.getByRole('textbox', { name: 'Text of “API filing”' }).fill('Filing through the API')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('main', { name: 'Canvas' }).getByRole('textbox')).toHaveCount(0)
    expect(text('o1')).toBe('API filing')

    await page.getByRole('button', { name: 'Decide “No” on “Does each funder expose an API?”' }).focus()
    await page.keyboard.press('Enter')
    await expect(box(page, 'Fork: Does each funder expose an API?')).toHaveAccessibleName(/decided: No/)
  } finally {
    owner.stop()
  }
})
