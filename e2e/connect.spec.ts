// Drawing wires by hand: a branch dragged to a box leads there, dropped on nothing gets a new outcome; a note dragged
// by its top to another box hangs there.
import { expect, test, type Page } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does every funder have an API?'
const NOTE = 'Two funders out of five publish an API.'
const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}

/** Drags from a handle of box `from` to the point (x, y), with the mouse. */
async function wire(page: Page, from: string, handle: string, x: number, y: number) {
  await page.locator(`.react-flow__node[data-id="${from}"]`).hover()
  const start = await page.locator(`.react-flow__node[data-id="${from}"] ${handle}`).boundingBox()
  if (!start) throw new Error(`${from} has no ${handle}`)
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, y, { steps: 8 })
  await page.mouse.up()
}

const middle = async (page: Page, name: string) => {
  const at = await box(page, name).boundingBox()
  return { x: (at?.x ?? 0) + (at?.width ?? 0) / 2, y: (at?.y ?? 0) + (at?.height ?? 0) / 2 }
}

test('a branch dragged to an outcome leads there, one dropped on nothing gets a new outcome, a note dragged hangs on its box', async ({
  page,
}) => {
  const owner = agent()
  const items = () => fields(fields(owner.aplat(['show', 'filing']).json.subject).items)
  try {
    await page.goto(
      owner.start('Connect', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Courier filing') },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', null) },
        { type: 'create', id: 'n1', item: { kind: 'note', text: NOTE, on: 'f1' } },
      ]),
    )
    await settled(page)
    const courier = await middle(page, 'Outcome: Courier filing')
    await wire(page, 'f1', '.react-flow__handle[data-handleid="b1"]', courier.x, courier.y)
    await expect
      .poll(() => fields(items().f1).branches)
      .toEqual([
        { label: 'Yes', to: 'o1' },
        { label: 'No', to: 'o2' },
      ])

    const api = await middle(page, 'Outcome: API filing')
    await wire(page, 'n1', '.react-flow__handle-top', api.x, api.y)
    await expect.poll(() => fields(items().n1).on).toBe('o1')

    const canvas = await page.getByRole('main', { name: 'Canvas' }).boundingBox()
    await wire(page, 'f1', '.react-flow__handle[data-handleid="b0"]', (canvas?.x ?? 0) + 200, (canvas?.y ?? 0) + 500)
    await page.getByRole('textbox', { name: 'Text of the new box' }).fill('Filing by hand')
    await page.keyboard.press('Enter')
    await expect
      .poll(() => fields(items().f1).branches)
      .toEqual([
        { label: 'Yes', to: 'o3' },
        { label: 'No', to: 'o2' },
      ])
    await expect(box(page, 'Outcome: Filing by hand')).toBeVisible()

    // Dropping a branch on nothing then pressing Escape deletes the blank outcome and restores its prior target (#135).
    await wire(page, 'f1', '.react-flow__handle[data-handleid="b0"]', (canvas?.x ?? 0) + 260, (canvas?.y ?? 0) + 560)
    await expect(page.getByRole('textbox', { name: 'Text of the new box' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect
      .poll(() => fields(items().f1).branches)
      .toEqual([
        { label: 'Yes', to: 'o3' },
        { label: 'No', to: 'o2' },
      ])
  } finally {
    owner.stop()
  }
})
