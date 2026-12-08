// The context menu: a right click on a box or on the canvas offers the commands that apply there, from the same table
// as the keys, and each one acts as its key does.
import { expect, test } from '@playwright/test'
import process from 'node:process'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const MOD = process.platform === 'darwin' ? '⌘' : 'Ctrl'

const F1 = 'Does every funder have an API?'
const NOTE = 'Two funders out of five publish an API.'
const SUBJECT = [
  { type: 'create', id: 'o1', item: outcome('API filing') },
  { type: 'create', id: 'o2', item: outcome('Batch filing') },
  { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2') },
  { type: 'create', id: 'n1', item: { kind: 'note', text: NOTE, on: 'f1' } },
]

test('a right click on a fork offers its decisions with their keys, and one decides it; the canvas offers the view', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Menu', SUBJECT))
    await settled(page)
    await box(page, `Fork: ${F1}`).click({ button: 'right' })
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem')).toHaveText([
      'Decide “Yes”1',
      'Decide “No”2',
      'Recommend “Yes”',
      'Recommend “No”',
      'Mark irreversible',
      'The world decides (a circle)',
      'Add a noteN',
      'Add a dangerD',
      'Edit the textEnter',
      'Keep only “Yes”',
      'Keep only “No”',
      'Reduce to an outcome',
      'DeleteDelete',
      'Zoom to this boxShift+2',
      'Show the whole subjectShift+1',
      `Undo${MOD}+Z`,
      `Redo${MOD}+Shift+Z`,
    ])
    await menu.getByRole('menuitem', { name: 'Decide “No”' }).click()
    await expect(box(page, `Fork: ${F1}`)).toHaveAccessibleName(/decided: No/)

    await box(page, `Fork: ${F1}`).click({ button: 'right' })
    await expect(page.getByRole('menuitem', { name: 'Reopen' })).toBeVisible()
    await page.keyboard.press('Escape')

    await box(page, `Note: ${NOTE}`).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Make it a danger' }).click()
    await expect(box(page, `Danger: ${NOTE}`)).toBeVisible()

    await page.getByRole('main', { name: 'Canvas' }).click({ button: 'right', position: { x: 8, y: 8 } })
    await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText([
      'New fork here',
      'New outcome here',
      'Free note',
      'Free danger',
      'New frame here',
      'Accept the recommendations',
      'Tidy the canvasShift+T',
      'Show the whole subjectShift+1',
      `Undo${MOD}+Z`,
      `Redo${MOD}+Shift+Z`,
    ])
  } finally {
    owner.stop()
  }
})
