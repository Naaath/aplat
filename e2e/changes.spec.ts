// What the agent changed since the user's last Done, listed beside the canvas: each row says who, what, on which
// box and when, and leads to the box when it still exists.
import process from 'node:process'
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, drag } from './page.ts'

const F1 = 'Does every funder have an API?'
const RENAMED = 'Does each funder expose an API?'

test('after a Done, the New marks and the panel show what the agent created, changed, replaced and deleted, and a row leads to its box', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Automatic filing', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Manual filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2') },
        { type: 'create', id: 'n1', item: { kind: 'note', text: 'Two funders out of five publish an API.', on: 'o1' } },
        { type: 'create', id: 'n2', item: { kind: 'note', text: 'Filing by hand takes a day.', on: 'o2' } },
      ]),
    )
    await expect(box(page, `Fork: ${F1}`)).toBeVisible()
    // Before the first Done the whole subject is new: there is nothing to list.
    const panel = page.getByRole('region', { name: /since your last Done/ })
    await expect(panel).toHaveCount(0)

    // The user reads and arranges, then hands the round back.
    await drag(page, 'Outcome: Manual filing', 0, 80)
    const waiting = owner.wait(0)
    await page.getByRole('button', { name: 'Done · send this round to the agent' }).click()
    expect((await waiting).code).toBe(0)
    await expect(panel).toContainText('The agent has changed nothing since your last Done')

    expect(
      owner.apply([
        { type: 'create', id: 'o3', item: { ...outcome('Batch filing'), at: { x: 4000, y: 3000 } } },
        { type: 'set', path: 'f1.text', value: RENAMED },
        { type: 'delete', id: 'n1' },
        { type: 'delete', id: 'n2' },
        { type: 'create', id: 'n2', item: { kind: 'note', text: 'Filing by hand takes two days.', on: 'o2' } },
      ]).code,
    ).toBe(0)
    await expect(panel).toHaveAccessibleName(/4 changes/)
    // The boxes the agent created, changed or replaced are marked New, and no other.
    const marked = /new since your last Done/
    await Promise.all([
      ...['Outcome: Batch filing', `Fork: ${RENAMED}`, 'Note: Filing by hand takes two days.'].map((name) =>
        expect(box(page, name)).toHaveAccessibleName(marked),
      ),
      ...['Outcome: API filing', 'Outcome: Manual filing'].map((name) =>
        expect(box(page, name)).not.toHaveAccessibleName(marked),
      ),
    ])
    const rows = panel.getByRole('listitem')
    await expect(rows).toHaveText([
      /^Outcome: Batch filing,\s*The agent created · /,
      /^Fork: Does each funder expose an API\?,\s*The agent changed the text · /,
      /^“Two funders out of five publish an API\.”,\s*The agent deleted · /,
      /^Note: Filing by hand takes two days\.,\s*The agent replaced it · /,
    ])
    // A deleted box is gone: its row names it by its text and leads nowhere.
    await expect(rows.nth(2).getByRole('button')).toHaveCount(0)
    if (process.env.APLAT_SCREENSHOT) await page.screenshot({ path: process.env.APLAT_SCREENSHOT })

    // The created outcome sits far off; its row moves the canvas to it and selects it.
    const batch = box(page, 'Outcome: Batch filing')
    await expect(batch).not.toBeInViewport()
    await panel.getByRole('button', { name: /Batch filing/ }).click()
    await expect(batch).toBeInViewport()
    await expect(batch).toBeFocused()

    // Collapsed, the panel keeps its heading and count and gives the canvas its room back.
    const toggle = panel.getByRole('button', { name: /since your last Done/ })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(rows).toHaveCount(0)
  } finally {
    owner.stop()
  }
})

test('a row of the panel names its box in full, however long its text', async ({ page }) => {
  const long =
    'Does every funder publish an API we can file through without a manual step, including the three regional ones?'
  const owner = agent()
  try {
    await page.goto(
      owner.start('Automatic filing', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Manual filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2') },
      ]),
    )
    await expect(box(page, `Fork: ${F1}`)).toBeVisible()
    await page.getByRole('button', { name: 'Done · send this round to the agent' }).click()
    expect(owner.apply([{ type: 'set', path: 'f1.text', value: long }]).code).toBe(0)
    const row = page.getByRole('region', { name: /since your last Done/ }).getByText(`Fork: ${long}`)
    await expect(row).toBeVisible()
    expect(
      await row.evaluate((el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).textOverflow !== 'ellipsis'),
    ).toBe(true)
  } finally {
    owner.stop()
  }
})
