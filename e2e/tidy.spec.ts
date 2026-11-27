// Tidy lays the whole subject out again in one request: branches left to right, nothing overlapping, notes under
// their box. A gesture the user asks for, never automatic.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { settled } from './page.ts'

const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}

test('tidy lays a tangled subject out left to right with nothing overlapping, in one request', async ({ page }) => {
  const owner = agent()
  const subject = () => fields(owner.aplat(['show', 'filing']).json.subject)
  try {
    // Every box piled on the same spot.
    const at = { x: 100, y: 100 }
    await page.goto(
      owner.start('Tidy', [
        { type: 'set', path: 'framing.destination', value: 'Every filing leaves on time without a hand' },
        { type: 'create', id: 'o1', item: { ...outcome('API filing'), at } },
        { type: 'create', id: 'o2', item: { ...outcome('Batch filing'), at } },
        { type: 'create', id: 'o3', item: { ...outcome('Manual filing'), at } },
        { type: 'create', id: 'f2', item: fork('Does every funder have an API?', 'o1', 'o2', { at }) },
        { type: 'create', id: 'f1', item: fork('Do we file automatically?', 'f2', 'o3', { at }) },
        { type: 'create', id: 'f3', item: fork('Do we file this year?', 'f1', 'o3', { at }) },
        {
          type: 'create',
          id: 'n1',
          item: { kind: 'note', text: 'Two funders out of five publish an API.', on: 'f2', at },
        },
      ]),
    )
    await settled(page)
    const before = Number(subject().version)
    await page.getByRole('main', { name: 'Canvas' }).focus()
    await page.keyboard.press('Shift+T')
    await expect.poll(() => Number(subject().version)).toBe(before + 1)
    await expect(page.getByRole('status').filter({ hasText: 'Tidied' })).toHaveText(/^Tidied: 7 boxes moved/)

    const rects = await page.locator('.react-flow__node').evaluateAll((nodes) =>
      nodes.map((node) => {
        const r = node.getBoundingClientRect()
        return { id: node.getAttribute('data-id') ?? '', left: r.left, right: r.right, top: r.top, bottom: r.bottom }
      }),
    )
    const of = (id: string) => rects.find((one) => one.id === id)
    expect((of('f1')?.right ?? 0) < (of('f2')?.left ?? 0)).toBe(true)
    expect((of('f2')?.right ?? 0) < (of('o1')?.left ?? 0)).toBe(true)
    expect((of('n1')?.top ?? 0) > (of('f2')?.bottom ?? 0)).toBe(true)
    const overlaps = rects.flatMap((a, i) =>
      rects
        .slice(i + 1)
        .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
        .map((b) => `${a.id}/${b.id}`),
    )
    expect(overlaps).toEqual([])

    // The view frames the tidied subject in the same gesture, the destination before it included: as Shift+1 frames it.
    const view = async () => {
      await settled(page)
      return page.locator('.react-flow__viewport').getAttribute('style')
    }
    const tidied = await view()
    await page.keyboard.press('Shift+1')
    expect(await view()).toBe(tidied)
  } finally {
    owner.stop()
  }
})
