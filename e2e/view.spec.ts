// The canvas as the user looks at it: legible when framed, driven from the keyboard, and never moved by the agent.
import { expect, test, type Page } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

/** A subject too wide to show whole at a legible zoom: eight forks in a row, each with an outcome below. */
const SUBJECT = [
  ...Array.from({ length: 9 }, (_, i) => ({
    type: 'create',
    id: `o${i + 1}`,
    item: outcome(i === 8 ? 'Arrive' : `Stop at step ${i + 1}`),
  })),
  // From the last fork back, so each one's target exists when it is created.
  ...Array.from({ length: 8 }, (_, i) => 8 - i).map((n) => ({
    type: 'create',
    id: `f${n}`,
    item: fork(`Go on past step ${n}?`, n === 8 ? 'o9' : `f${n + 1}`, `o${n}`, n === 8 ? { irreversible: true } : {}),
  })),
  { type: 'create', id: 'n1', item: { kind: 'note', text: 'Two funders out of five publish an API.', on: 'f1' } },
  { type: 'create', id: 'd1', item: { kind: 'danger', text: 'A filing cannot be recalled.', on: 'f2' } },
]

/** A fork whose labels are longer than the room between it and the next column. */
const LONG = [
  { type: 'create', id: 'o1', item: outcome('Cases run on demand, locally') },
  { type: 'create', id: 'o2', item: outcome('Cases gate every PR') },
  { type: 'create', id: 'o3', item: outcome('No automatic check for now') },
  {
    type: 'create',
    id: 'f2',
    item: {
      ...fork('How are drafts checked meanwhile?', 'o2', 'o3'),
      branches: [
        { label: 'Graders read the operations sent', to: 'o2' },
        { label: 'Wait for a fixed Claude version', to: 'o3' },
      ],
    },
  },
  {
    type: 'create',
    id: 'f1',
    item: {
      ...fork('Where do the cases run?', 'o1', 'f2'),
      branches: [
        { label: 'On the laptop, before each release', to: 'o1' },
        { label: 'In CI on every PR', to: 'f2' },
      ],
    },
  },
]

const zoom = (page: Page) =>
  page.locator('.react-flow__viewport').evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a)
const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.closest('.react-flow__node')?.getAttribute('data-id'))

test('framing a subject too wide to show whole stops where every text is 12 px on screen, tags 11', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Deep subject', SUBJECT))
    await expect(box(page, 'Fork: Go on past step 1')).toBeInViewport()
    await settled(page)
    expect(await zoom(page)).toBeLessThan(1)
    const scale = await zoom(page)
    // Every element that writes text of its own, at its size on screen; tags are the uppercase monospace ones.
    const sizes = await page.locator('.react-flow__viewport').evaluate((viewport, z) => {
      const own = [...viewport.querySelectorAll('*')].filter((el) =>
        [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim()),
      )
      return own.map((el) => {
        const style = getComputedStyle(el)
        return {
          text: el.textContent,
          px: Number.parseFloat(style.fontSize) * z,
          tag: style.textTransform === 'uppercase' || style.fontFamily.includes('JetBrains'),
        }
      })
    }, scale)
    expect(sizes.filter((one) => one.tag).length).toBeGreaterThan(0)
    expect(sizes.filter((one) => one.px < (one.tag ? 11 : 12) - 0.01)).toEqual([])

    // Zoomed far out by hand, the fit shortcut comes back to the same floor, not to a view of everything.
    await page.mouse.move(700, 450)
    await page.mouse.wheel(0, 4000)
    await expect.poll(() => zoom(page)).toBeLessThan(0.5)
    await page.getByRole('main', { name: 'Canvas' }).focus()
    await page.keyboard.press('Shift+Digit1')
    await expect.poll(() => zoom(page)).toBeCloseTo(scale, 3)
    await expect(box(page, 'Fork: Go on past step 1')).toBeInViewport()
  } finally {
    owner.stop()
  }
})

test('long branch labels never overlap a box or each other, and read in full on hover', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Long labels', LONG))
    await expect(box(page, 'Fork: Where do the cases run?')).toBeVisible()
    await settled(page)
    const rects = (selector: string) =>
      page.locator(selector).evaluateAll((all) =>
        all.map((el) => {
          const r = el.getBoundingClientRect()
          return { name: el.textContent ?? '', left: r.left, right: r.right, top: r.top, bottom: r.bottom }
        }),
      )
    const labels = await rects('.react-flow__node button[title]')
    const boxes = await rects('.react-flow__node > div')
    expect(labels).toHaveLength(4)
    type Rect = (typeof labels)[number]
    const meet = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    const overlaps = labels.flatMap((label, i) =>
      labels
        .slice(i + 1)
        .concat(boxes)
        .filter((other) => meet(label, other)),
    )
    expect(overlaps).toEqual([])

    const long = page.locator('.react-flow__node button[title]').filter({ hasText: 'On the laptop' })
    await expect(long).toHaveAttribute('title', /On the laptop, before each release/)
    await long.hover()
    await expect
      .poll(() => long.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1))
      .toBe(true)
  } finally {
    owner.stop()
  }
})

test('the arrow keys follow the branches without moving a box, 2 decides, and shift+2 zooms to the selection', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Deep subject', SUBJECT))
    const first = box(page, 'Fork: Go on past step 1')
    await first.click()
    const before = await first.boundingBox()
    await page.keyboard.press('ArrowRight')
    expect(await focused(page)).toBe('f2')
    await page.keyboard.press('ArrowDown')
    expect(await focused(page)).toBe('o1')
    await page.keyboard.press('ArrowUp')
    expect(await focused(page)).toBe('f2')
    await page.keyboard.press('ArrowLeft')
    expect(await focused(page)).toBe('f1')
    expect(await first.boundingBox()).toEqual(before)

    await page.keyboard.press('2')
    await expect(first).toHaveAccessibleName(/decided: No/)
    await expect(box(page, 'Fork: Go on past step 2')).toHaveAccessibleName(/rejected/)
    await expect(page.getByRole('status').filter({ hasText: 'Decided' })).toHaveText(
      'Decided “Go on past step 1?”: No. 8 outcomes rejected. Everything is decided: Stop at step 1.',
    )

    await page.keyboard.press('Shift+Digit2')
    await expect.poll(() => zoom(page)).toBeCloseTo(1.5, 2)
    await expect(first).toBeInViewport()
  } finally {
    owner.stop()
  }
})

test('an agent change arrives marked new, without moving the view, the selection or a box', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Automatic filing', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Manual filing') },
        { type: 'create', id: 'f1', item: fork('Does every funder have an API?', 'o1', 'o2') },
      ]),
    )
    await page.getByRole('button', { name: 'Done · send this round to the agent' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Sent' })).toBeVisible()
    const f1 = box(page, 'Fork: Does every funder have an API?')
    await f1.click()
    const view = await page.locator('.react-flow__viewport').getAttribute('style')
    const where = await Promise.all([f1, box(page, 'Outcome: API filing')].map((one) => one.boundingBox()))

    expect(
      owner.apply([
        { type: 'create', id: 'o3', item: outcome('Batch filing') },
        { type: 'set', path: 'o2.text', value: 'Manual filing on the portal' },
      ]).code,
    ).toBe(0)
    await expect(box(page, 'Outcome: Batch filing')).toHaveAccessibleName(/new since your last Done/)
    await expect(box(page, 'Outcome: Manual filing on the portal')).toHaveAccessibleName(/new since your last Done/)
    await expect(f1).not.toHaveAccessibleName(/new/)
    expect(await page.locator('.react-flow__viewport').getAttribute('style')).toBe(view)
    expect(await Promise.all([f1, box(page, 'Outcome: API filing')].map((one) => one.boundingBox()))).toEqual(where)
    await expect(page.locator('.react-flow__node.selected')).toHaveAttribute('data-id', 'f1')
  } finally {
    owner.stop()
  }
})

test('the canvas opens framed: no box moves once it shows, so a click at load lands where it aims', async ({
  page,
}) => {
  const owner = agent()
  try {
    // Each frame, the view's transform while a box shows.
    await page.addInitScript(() => {
      const seen = new Set<string>()
      Object.assign(window, { seen })
      const sample = () => {
        const node = document.querySelector('.react-flow__node')
        const view = document.querySelector('.react-flow__viewport')
        if (node && view && node.checkVisibility({ visibilityProperty: true }))
          seen.add(getComputedStyle(view).transform)
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    await page.goto(owner.start('Framed', LONG))
    await expect(box(page, 'Fork: Where do the cases run')).toBeVisible()
    await settled(page)
    expect(await page.evaluate(() => [...Reflect.get(window, 'seen')])).toHaveLength(1)
  } finally {
    owner.stop()
  }
})

test('a box the agent deletes and creates again in one request is placed next to what it now hangs from', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Replaced', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Manual filing') },
        { type: 'create', id: 'o3', item: outcome('Batch filing') },
        { type: 'create', id: 'f2', item: fork('Do we batch the rest?', 'o3', 'o2') },
        { type: 'create', id: 'f1', item: fork('Does every funder have an API?', 'o1', 'f2') },
      ]),
    )
    await expect(box(page, 'Outcome: API filing')).toBeVisible()
    // o1 comes back under f2 instead of f1, in the column right of f2, where o1 was never drawn.
    expect(
      owner.apply([
        { type: 'delete', id: 'o1' },
        { type: 'create', id: 'o1', item: outcome('API filing, again') },
        { type: 'connect', fork: 'f2', branch: 0, to: 'o1' },
      ]).code,
    ).toBe(0)
    const again = box(page, 'Outcome: API filing, again')
    await expect(again).toBeVisible()
    const [o1, f2] = await Promise.all(
      [again, box(page, 'Fork: Do we batch the rest?')].map((one) => one.boundingBox()),
    )
    expect(o1?.x).toBeGreaterThan((f2?.x ?? Infinity) + (f2?.width ?? 0))
  } finally {
    owner.stop()
  }
})

for (const [title, ops, first] of [
  ['fits', LONG, 'Fork: Where do the cases run'],
  ['is too wide', SUBJECT, 'Fork: Go on past step 1'],
] as const) {
  test(`the canvas opens on the subject’s top, with no empty band above it, when it ${title}`, async ({ page }) => {
    const owner = agent()
    try {
      await page.goto(owner.start(title, ops))
      await expect(box(page, first)).toBeInViewport()
      await settled(page)
      const canvas = await page.getByRole('main', { name: 'Canvas' }).boundingBox()
      const tops = await page
        .locator('.react-flow__node')
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top))
      expect(Math.min(...tops) - (canvas?.y ?? 0)).toBeLessThanOrEqual(48)
    } finally {
      owner.stop()
    }
  })
}

/** The element shows all its text: nothing clamped, nothing cut. */
const whole = (el: Element) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1

test('a branch label and a note of a real subject read whole without hovering', async ({ page }) => {
  const label = 'Nouveau serveur, réplication logique'
  const note =
    'Autre cible possible : Postgres 18, supporté jusqu’en nov. 2030 (17 : nov. 2029) ; son pg_upgrade garde les statistiques du planificateur'
  const owner = agent()
  try {
    await page.goto(
      owner.start('Postgres', [
        { type: 'create', id: 'o1', item: outcome('Prod migrée le dimanche 13 déc.') },
        { type: 'create', id: 'o2', item: outcome('Bascule par réplication logique') },
        {
          type: 'create',
          id: 'f1',
          item: {
            ...fork('Méthode de migration ?', 'o1', 'o2'),
            branches: [
              { label: 'En place : pg_upgrade --copy', to: 'o1' },
              { label, to: 'o2' },
            ],
          },
        },
        { type: 'create', id: 'n1', item: { kind: 'note', text: note, on: 'f1' } },
      ]),
    )
    await settled(page)
    expect(await page.getByRole('button', { name: `Decide “${label}”`, exact: false }).evaluate(whole)).toBe(true)
    expect(await page.getByText(note, { exact: true }).evaluate(whole)).toBe(true)
  } finally {
    owner.stop()
  }
})
