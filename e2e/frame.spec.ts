// A frame groups the boxes of one track: moving it moves what it holds, and its corner resizes it.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { settled } from './page.ts'

const F1 = 'Does every funder have an API?'
const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}

test('dragging a frame carries the boxes inside it, and its corner resizes it, each kept by the owner', async ({
  page,
}) => {
  const owner = agent()
  const items = () => fields(fields(owner.aplat(['show', 'filing']).json.subject).items)
  try {
    await page.goto(
      owner.start('Frames', [
        { type: 'create', id: 'o1', item: { ...outcome('API filing'), at: { x: 400, y: 0 } } },
        { type: 'create', id: 'o2', item: { ...outcome('Batch filing'), at: { x: 400, y: 88 } } },
        { type: 'create', id: 'f1', item: fork(F1, 'o1', 'o2', { at: { x: 0, y: 0 } }) },
        {
          type: 'create',
          id: 'fr1',
          item: { kind: 'frame', text: 'Track: the API', at: { x: -40, y: -40 }, size: { w: 700, h: 220 } },
        },
        { type: 'create', id: 'o3', item: { ...outcome('Courier'), at: { x: 0, y: 400 } } },
        // A note of a box outside the frame, drawn inside it, and a note of a box inside, drawn outside it.
        {
          type: 'create',
          id: 'n1',
          item: { kind: 'note', text: 'Couriers cost more.', on: 'o3', at: { x: 300, y: 100 } },
        },
        { type: 'create', id: 'n2', item: { kind: 'note', text: 'Checked in March.', on: 'f1', at: { x: 0, y: 260 } } },
      ]),
    )
    await settled(page)
    const frame = page.locator('.react-flow__node[data-id="fr1"]')
    const start = await frame.boundingBox()
    if (!start) throw new Error('the frame is not drawn')
    // Grab the frame by its empty bottom left, then move it down.
    await page.mouse.move(start.x + 12, start.y + start.height - 12)
    await page.mouse.down()
    await page.mouse.move(start.x + 12, start.y + start.height + 28, { steps: 6 })
    await page.mouse.move(start.x + 12, start.y + start.height + 68, { steps: 6 })
    await page.mouse.up()
    await expect.poll(() => fields(items().f1).at).not.toEqual({ x: 0, y: 0 })
    const [frameAt, forkAt, courierAt] = [fields(items().fr1).at, fields(items().f1).at, fields(items().o3).at]
    expect(fields(forkAt).y).toBe(Number(fields(frameAt).y) + 40)
    expect(courierAt).toEqual({ x: 0, y: 400 })
    expect(fields(items().n1).at).toEqual({ x: 300, y: 100 })
    expect(fields(fields(items().n2).at).y).toBe(Number(fields(frameAt).y) + 300)

    await frame.click({ position: { x: 12, y: start.height - 12 } })
    const corner = page.locator('.react-flow__node[data-id="fr1"] .react-flow__resize-control.bottom.right').first()
    const grip = await corner.boundingBox()
    if (!grip) throw new Error('the frame shows no corner to resize it')
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x + 100, grip.y + 60, { steps: 8 })
    await page.mouse.up()
    await expect.poll(() => fields(fields(items().fr1).size).w).toBeGreaterThan(700)
  } finally {
    owner.stop()
  }
})
