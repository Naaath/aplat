// The canvas under a real mouse, as the validated prototype: the middle button and Space move the view, a drag on nothing
// is a lasso, a tool places its box where the user clicks, Link draws from box to box, a box carries its notes.
import { expect, test, type Page } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, drag, settled } from './page.ts'

const F1 = 'Does every funder have an API?'
const NOTE = 'Two funders out of five publish one.'
const SUBJECT = [
  { type: 'create', id: 'o1', item: { ...outcome('API filing'), at: { x: 400, y: 0 } } },
  { type: 'create', id: 'o2', item: { ...outcome('Batch filing'), at: { x: 400, y: 120 } } },
  { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2', { at: { x: 0, y: 40 } }) },
  { type: 'create', id: 'n1', item: { kind: 'note', text: NOTE, on: 'f1', at: { x: 16, y: 160 } } },
]
const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}

const open = async (page: Page) => {
  const owner = agent()
  const items = () => fields(fields(owner.aplat(['show', 'filing']).json.subject).items)
  await page.goto(owner.start('Gestures', SUBJECT))
  await expect(box(page, `Fork: ${F1}`)).toBeVisible()
  await settled(page)
  return { owner, items }
}
const middle = async (page: Page, name: string) => {
  const at = await box(page, name).boundingBox()
  if (!at) throw new Error(`${name} is not drawn`)
  return { x: at.x + at.width / 2, y: at.y + at.height / 2 }
}
const stroke = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }, button?: 'middle') => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down({ button })
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 })
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await page.mouse.up({ button })
}
const sheet = (page: Page) => page.getByRole('complementary', { name: 'Selected box' })
const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: new RegExp(`^${name}`) })

test('the middle button moves the view, over a box as over nothing, and so does Space held', async ({ page }) => {
  const { owner, items } = await open(page)
  try {
    const before = await middle(page, `Fork: ${F1}`)
    await stroke(page, before, { x: before.x + 80, y: before.y + 60 }, 'middle')
    await expect.poll(() => middle(page, `Fork: ${F1}`)).toEqual({ x: before.x + 80, y: before.y + 60 })

    const bare = { x: before.x, y: before.y + 400 }
    await page.keyboard.down('Space')
    await stroke(page, bare, { x: bare.x - 80, y: bare.y - 60 })
    await page.keyboard.up('Space')
    await expect.poll(() => middle(page, `Fork: ${F1}`)).toEqual(before)
    // The view moved, no box did.
    expect(fields(items().f1).at).toEqual({ x: 0, y: 40 })
  } finally {
    owner.stop()
  }
})

test('a lasso selects the boxes it crosses; one drags them all, the sheet frames them, Delete deletes them', async ({
  page,
}) => {
  const { owner, items } = await open(page)
  try {
    const [a, b] = [await middle(page, 'Outcome: API filing'), await middle(page, 'Outcome: Batch filing')]
    await stroke(page, { x: a.x + 130, y: a.y - 60 }, { x: b.x + 20, y: b.y + 10 })
    await expect(sheet(page)).toContainText('Selection 2')

    await drag(page, 'Outcome: API filing', 80, 40)
    await expect.poll(() => fields(items().o1).at).toEqual({ x: 480, y: 40 })
    expect(fields(items().o2).at).toEqual({ x: 480, y: 160 })

    await sheet(page).getByRole('button', { name: 'Frame the selection' }).click()
    await page.getByRole('textbox', { name: 'Text of “Frame”' }).fill('Filing')
    await page.keyboard.press('Enter')
    await expect.poll(() => fields(items().fr2 ?? items().fr3).text).toBe('Filing')

    await page.mouse.click(a.x - 100, a.y + 400)
    await box(page, 'Outcome: API filing').click()
    await box(page, 'Outcome: Batch filing').click({ modifiers: ['Shift'] })
    await expect(sheet(page)).toContainText('Selection 2')
    await page.keyboard.press('Delete')
    await expect.poll(() => [items().o1, items().o2]).toEqual([undefined, undefined])
  } finally {
    owner.stop()
  }
})

test('a tool places its box where the user clicks: a fork with its two outcomes, a note on the box clicked', async ({
  page,
}) => {
  const { owner, items } = await open(page)
  try {
    const at = await middle(page, `Fork: ${F1}`)
    await tool(page, 'Fork').click()
    await expect(tool(page, 'Fork')).toHaveAttribute('aria-pressed', 'true')
    await page.mouse.click(at.x, at.y + 300)
    await page.getByRole('textbox', { name: 'Text of “New question?”' }).fill('Do we hire a courier?')
    await page.keyboard.press('Enter')
    await expect.poll(() => fields(items().f3).text).toBe('Do we hire a courier?')
    expect(Object.values(items()).filter((one) => fields(one).text === 'To be written')).toHaveLength(2)
    await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true')

    await page.mouse.click(at.x, at.y + 500)
    await page.keyboard.press('d')
    await page.mouse.click(at.x, at.y)
    await page.getByRole('textbox', { name: 'Text of the new box' }).fill('The API may change')
    await page.keyboard.press('Enter')
    await expect
      .poll(() => Object.values(items()).find((one) => fields(one).kind === 'danger'))
      .toMatchObject({ on: 'f1', text: 'The API may change' })

    // Left without a word, the box is not kept.
    await page.keyboard.press('Escape')
    await page.keyboard.press('i')
    await page.mouse.click(at.x + 200, at.y + 500)
    await page.getByRole('textbox', { name: 'Text of the new box' }).press('Escape')
    await expect.poll(() => Object.values(items()).filter((one) => fields(one).text === '')).toEqual([])
  } finally {
    owner.stop()
  }
})

test('Link draws from a note to a box, two clicks on nothing create an outcome, and a box carries its notes', async ({
  page,
}) => {
  const { owner, items } = await open(page)
  try {
    await drag(page, `Fork: ${F1}`, 0, -40)
    await expect.poll(() => fields(items().f1).at).toEqual({ x: 0, y: 0 })
    expect(fields(items().n1).at).toEqual({ x: 16, y: 120 })

    await tool(page, 'Link').click()
    await stroke(page, await middle(page, `Note: ${NOTE}`), await middle(page, 'Outcome: Batch filing'))
    await expect.poll(() => fields(items().n1).on).toBe('o2')

    const at = await middle(page, `Fork: ${F1}`)
    await page.mouse.dblclick(at.x, at.y + 350)
    await page.getByRole('textbox', { name: 'Text of the new box' }).fill('Nothing changes')
    await page.keyboard.press('Enter')
    await expect
      .poll(() => Object.values(items()).filter((one) => fields(one).text === 'Nothing changes'))
      .toHaveLength(1)
  } finally {
    owner.stop()
  }
})

test('the wheel moves the view, Ctrl and the wheel zooms, and the arrows move what is selected', async ({ page }) => {
  const { owner, items } = await open(page)
  try {
    const before = await middle(page, `Fork: ${F1}`)
    await page.mouse.move(before.x + 500, before.y + 300)
    await page.mouse.wheel(0, 50)
    await expect.poll(async () => (await middle(page, `Fork: ${F1}`)).y).toBeLessThan(before.y)
    const zoom = page.getByRole('button', { name: /^\d+ %$/ })
    const was = await zoom.textContent()
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, 100)
    await page.keyboard.up('Control')
    await expect(zoom).not.toHaveText(was ?? '')

    await box(page, `Fork: ${F1}`).click()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Shift+ArrowDown')
    await expect.poll(() => fields(items().f1).at).toEqual({ x: 8, y: 80 })
  } finally {
    owner.stop()
  }
})

test('a click selects a box that stands off the grid and moves nothing', async ({ page }) => {
  const { owner, items } = await open(page)
  try {
    expect(owner.apply([{ type: 'set', path: 'f1.at', value: { x: 3, y: 43.5 } }]).code).toBe(0)
    const at = await settled(page).then(() => middle(page, `Fork: ${F1}`))
    // As a hand clicks: a pixel astray.
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.mouse.move(at.x + 1, at.y)
    await page.mouse.up()
    await expect(sheet(page)).toBeVisible()
    // Saved after the click, so a move the click had sent would already be in.
    await page.keyboard.press('1')
    await expect.poll(() => fields(items().f1).chosen).toBe(0)
    expect(fields(items().f1).at).toEqual({ x: 3, y: 43.5 })
    expect(await middle(page, `Fork: ${F1}`)).toEqual(at)
  } finally {
    owner.stop()
  }
})

test('while the JSON shows, no key reaches the canvas behind it, and Escape closes it', async ({ page }) => {
  const { owner, items } = await open(page)
  try {
    await page.getByRole('button', { name: 'JSON' }).click()
    const dialog = page.getByRole('dialog', { name: 'What the agent reads back' })
    await expect(dialog).toContainText(F1)
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Delete')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(Object.keys(items())).toHaveLength(SUBJECT.length)
  } finally {
    owner.stop()
  }
})

test('an irreversible decision takes Enter, or the same branch clicked again; a click elsewhere gives up', async ({
  page,
}) => {
  const { owner, items } = await open(page)
  try {
    const ops = [
      { type: 'set', path: 'f1.irreversible', value: true },
      { type: 'set', path: 'f1.premortem', value: 'A year on, the API was gone.' },
    ]
    expect(owner.apply(ops).code).toBe(0)
    const yes = page.getByRole('button', { name: `Decide “Yes” on “${F1}”` })
    const dialog = page.getByRole('alertdialog')
    await yes.click()
    await expect(dialog).toContainText('A year on, the API was gone.')
    await page.mouse.click(700, 200)
    await expect(dialog).toBeHidden()
    expect(fields(items().f1).chosen).toBe(null)

    const at = await yes.boundingBox()
    if (!at) throw new Error('the branch is not drawn')
    await yes.click()
    await expect(dialog).toBeVisible()
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
    await expect.poll(() => fields(items().f1).chosen).toBe(0)

    await page.getByRole('button', { name: 'Close the verdict' }).click()
    await page.getByRole('button', { name: `Decide “No” on “${F1}”` }).click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Enter')
    await expect.poll(() => fields(items().f1).chosen).toBe(1)
  } finally {
    owner.stop()
  }
})

test('a fork keeps one branch, an outcome turns into a fork, a chosen branch clicked again reopens', async ({
  page,
}) => {
  const { owner, items } = await open(page)
  try {
    const yes = page.getByRole('button', { name: `Decide “Yes” on “${F1}”` })
    await yes.click()
    await expect.poll(() => fields(items().f1).chosen).toBe(0)
    // Everything is decided: the verdict shows over the canvas until it is closed.
    await page.getByRole('button', { name: 'Close the verdict' }).click()
    await page.getByRole('button', { name: '“Yes”, decided' }).click()
    await expect.poll(() => fields(items().f1).chosen).toBe(null)

    await box(page, 'Outcome: API filing').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Turn into a fork' }).click()
    await page.getByRole('textbox', { name: 'Text of “API filing?”' }).press('Enter')
    await expect.poll(() => items().o1).toBe(undefined)

    await box(page, `Fork: ${F1}`).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Keep only “No”' }).click()
    await expect.poll(() => items().f1).toBe(undefined)
    expect(fields(items().n1).on).toBe('o2')
  } finally {
    owner.stop()
  }
})
