// Undo and redo on the canvas: Ctrl or Cmd-Z takes back the user's latest change and Shift with it puts it back,
// each said and shown on its box; a change an agent reworked since is not taken back, the page says who changed
// what, and the next Ctrl-Z goes on with the change before it.
import { expect, test, type Page } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box } from './page.ts'

const F1 = 'Does every funder have an API?'
const NOTE = 'Two funders out of five publish an API.'
const REWORDED = 'Three funders out of five publish an API.'
const SUBJECT = [
  { type: 'create', id: 'o1', item: outcome('API filing') },
  { type: 'create', id: 'o2', item: outcome('Batch filing') },
  { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2') },
  { type: 'create', id: 'o3', item: outcome('Courier') },
  { type: 'create', id: 'n1', item: { kind: 'note', text: NOTE, on: 'o3' } },
]

const said = (page: Page) => page.getByRole('main', { name: 'Canvas' }).getByRole('status')
const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}
/** The `chosen` of a fork as the owner holds it. */
const chosen = (owner: ReturnType<typeof agent>, id: string) =>
  fields(fields(fields(owner.aplat(['show', 'filing']).json.subject).items)[id]).chosen

test('Ctrl-Z takes back a decision and Shift-Ctrl-Z puts it back, each said and shown on its box', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Undo', SUBJECT))
    const question = box(page, `Fork: ${F1}`)
    await question.focus()
    await page.keyboard.press('1')
    await expect.poll(() => chosen(owner, 'f1')).toBe(0)

    await page.getByRole('main', { name: 'Canvas' }).focus()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(said(page)).toHaveText(`Undone: Decide “Yes” on “${F1}”.`)
    await expect.poll(() => chosen(owner, 'f1')).toBeNull()
    await expect(question).toBeFocused()

    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect(said(page)).toHaveText(`Redone: Decide “Yes” on “${F1}”.`)
    await expect.poll(() => chosen(owner, 'f1')).toBe(0)
  } finally {
    owner.stop()
  }
})

test('an undo an agent reworked since says who changed what and shows it; the next Ctrl-Z takes back the one before', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Undo', SUBJECT))
    await box(page, `Fork: ${F1}`).focus()
    await page.keyboard.press('1')
    await box(page, `Note: ${NOTE}`).hover()
    await page.getByRole('button', { name: `Make “${NOTE}” a danger` }).click()
    await expect(box(page, `Danger: ${NOTE}`)).toBeVisible()
    expect(owner.apply([{ type: 'set', path: 'n1.text', value: REWORDED }]).code).toBe(0)
    await expect(box(page, `Danger: ${REWORDED}`)).toBeVisible()

    await page.getByRole('main', { name: 'Canvas' }).focus()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(said(page)).toHaveText(
      `Not undone: the agent changed “${REWORDED}” after it. Undo again to take back the one before.`,
    )
    await expect(box(page, `Danger: ${REWORDED}`)).toBeFocused()
    expect(chosen(owner, 'f1')).toBe(0)

    await page.keyboard.press('ControlOrMeta+z')
    await expect(said(page)).toHaveText(`Undone: Decide “Yes” on “${F1}”.`)
    await expect.poll(() => chosen(owner, 'f1')).toBeNull()
    await expect(box(page, `Danger: ${REWORDED}`)).toBeVisible()
  } finally {
    owner.stop()
  }
})

test('after a click on Reopen, which leaves the focus on the page, Ctrl-Z still takes the reopen back', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Undo', SUBJECT))
    await box(page, `Fork: ${F1}`).focus()
    await page.keyboard.press('1')
    await expect.poll(() => chosen(owner, 'f1')).toBe(0)
    await page.getByRole('button', { name: `Reopen “${F1}”` }).click()
    await expect.poll(() => chosen(owner, 'f1')).toBeNull()

    await page.keyboard.press('ControlOrMeta+z')
    await expect(said(page)).toHaveText(`Undone: Reopen “${F1}”.`)
    await expect.poll(() => chosen(owner, 'f1')).toBe(0)
  } finally {
    owner.stop()
  }
})

test('a redo that decides an irreversible fork again asks first, quoting its pre-mortem', async ({ page }) => {
  const premortem = 'A year on, the API changed and every filing bounced.'
  const owner = agent()
  try {
    await page.goto(
      owner.start('Undo', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2', { irreversible: true, premortem }) },
      ]),
    )
    await box(page, `Fork: ${F1}`).focus()
    await page.keyboard.press('1')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Decide “Yes”' }).click()
    await expect.poll(() => chosen(owner, 'f1')).toBe(0)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => chosen(owner, 'f1')).toBeNull()

    await page.keyboard.press('ControlOrMeta+Shift+z')
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText(premortem)
    expect(chosen(owner, 'f1')).toBeNull()
    await confirm.getByRole('button', { name: 'Decide “Yes”' }).click()
    await expect(said(page)).toHaveText(`Redone: Decide “Yes” on “${F1}”.`)
    await expect.poll(() => chosen(owner, 'f1')).toBe(0)
  } finally {
    owner.stop()
  }
})

test('a redo an agent blocked says the next redo puts back the one before', async ({ page }) => {
  const renamed = 'Does each funder expose an API?'
  const owner = agent()
  try {
    await page.goto(owner.start('Undo', SUBJECT))
    await box(page, `Fork: ${F1}`).focus()
    await page.keyboard.press('1')
    await expect.poll(() => chosen(owner, 'f1')).toBe(0)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => chosen(owner, 'f1')).toBeNull()
    expect(owner.apply([{ type: 'set', path: 'f1.text', value: renamed }]).code).toBe(0)
    await expect(box(page, `Fork: ${renamed}`)).toBeVisible()

    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect(said(page)).toHaveText(
      `Not redone: the agent changed “${renamed}” after it. Redo again to put back the one before.`,
    )
  } finally {
    owner.stop()
  }
})

test('while the pre-mortem dialog or the context menu is open, Ctrl-Z does nothing behind it', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Undo', [
        ...SUBJECT,
        { type: 'create', id: 'o4', item: outcome('Courier filing') },
        {
          type: 'create',
          id: 'f2',
          item: fork('Do we sign now?', 'o3', 'o4', { irreversible: true, premortem: 'Too early' }),
        },
      ]),
    )
    await box(page, `Fork: ${F1}`).focus()
    await page.keyboard.press('1')
    await expect.poll(() => chosen(owner, 'f1')).toBe(0)

    await box(page, 'Fork: Do we sign now?').focus()
    await page.keyboard.press('1')
    await expect(page.getByRole('alertdialog')).toBeVisible()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(page.getByRole('alertdialog')).toBeVisible()
    expect(chosen(owner, 'f1')).toBe(0)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('alertdialog')).toBeHidden()

    await box(page, `Fork: ${F1}`).click({ button: 'right' })
    await expect(page.getByRole('menu')).toBeVisible()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(page.getByRole('menu')).toBeVisible()
    expect(chosen(owner, 'f1')).toBe(0)
  } finally {
    owner.stop()
  }
})

test('the pre-mortem dialog is modal: a click outside it reaches nothing, and keys still act on nothing behind it', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Undo', [
        ...SUBJECT,
        { type: 'create', id: 'o4', item: outcome('Courier filing') },
        {
          type: 'create',
          id: 'f2',
          item: fork('Do we sign now?', 'o3', 'o4', { irreversible: true, premortem: 'Too early' }),
        },
      ]),
    )
    // A decision taken back, so a redo waits.
    await box(page, `Fork: ${F1}`).focus()
    await page.keyboard.press('1')
    await expect.poll(() => chosen(owner, 'f1')).toBe(0)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => chosen(owner, 'f1')).toBeNull()

    await box(page, 'Fork: Do we sign now?').focus()
    await page.keyboard.press('1')
    await expect(page.getByRole('alertdialog')).toBeVisible()
    // A click on another box behind the dialog, then its keys.
    // Hidden from the accessibility tree while the dialog is up, the box is found by its id.
    const behind = await page.locator('.react-flow__node[data-id="f1"]').boundingBox()
    await page.mouse.click((behind?.x ?? 0) + 10, (behind?.y ?? 0) + 10)
    await page.keyboard.press('2')
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect(page.getByRole('alertdialog')).toBeVisible()
    expect(chosen(owner, 'f2')).toBeNull()
    expect(chosen(owner, 'f1')).toBeNull()
  } finally {
    owner.stop()
  }
})
