// Deciding on the page against a real owner, where the order, the words and the controls matter: two gestures in
// a row, a decision that changes nothing, Done after Sent, the keyboard, the narrow window, contrast and targets.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, settled } from './page.ts'

const F1 = 'Does the filing leave without a manual step?'
const F2 = 'Does every funder have an API?'
const F3 = 'Do we sign the vendor contract now?'
const FILING = [
  { type: 'create', id: 'o1', item: outcome('API filing') },
  { type: 'create', id: 'o2', item: outcome('Batch filing') },
  { type: 'create', id: 'o3', item: outcome('Manual filing on the portal') },
  { type: 'create', id: 'f2', item: fork(F2, 'o1', 'o2', { recommended: 0 }) },
  { type: 'create', id: 'f3', item: fork(F3, 'o3', 'o2', { irreversible: true }) },
  { type: 'create', id: 'f1', item: fork(F1, 'f2', 'f3') },
]

const decideOn = (page: Page, label: string, question: string) =>
  page.getByRole('button', { name: `Decide “${label}” on “${question}”`, exact: false })
const done = (page: Page) => page.getByRole('button', { name: 'Done · send this round to the agent' })
const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {}
/** The `chosen` of a fork as the owner holds it. */
const chosen = (owner: ReturnType<typeof agent>, id: string) =>
  fields(fields(fields(owner.aplat(['show', 'filing']).json.subject).items)[id]).chosen

// WCAG relative luminance of a computed `rgb(...)` colour, and the contrast of two.
const luminance = (rgb: string) => {
  const [r = 0, g = 0, b = 0] = (rgb.match(/[\d.]+/g) ?? []).map((c) => {
    const s = Number(c) / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].toSorted((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
/** The contrast of a text on the nearest background behind it that is not transparent. */
const legibility = (target: Locator) =>
  target.evaluate((el) => {
    const ink = getComputedStyle(el).color
    let at: Element | null = el
    while (at && getComputedStyle(at).backgroundColor === 'rgba(0, 0, 0, 0)') at = at.parentElement
    return { ink, ground: at ? getComputedStyle(at).backgroundColor : 'rgb(255, 255, 255)' }
  })

test('two gestures in a row reach the owner in order, even when the first is slow', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Order', FILING))
    await expect(box(page, `Fork: ${F2}`)).toBeVisible()
    let first = true
    await page.route('**/ops', async (route) => {
      if (first) {
        first = false
        await new Promise((resolve) => setTimeout(resolve, 600))
      }
      await route.continue()
    })
    await decideOn(page, 'No', F2).click()
    await page.getByRole('button', { name: `Reopen “${F2}”` }).click()
    await expect.poll(() => owner.aplat(['show', 'filing']).json.version).toBe(4)
    expect(chosen(owner, 'f2')).toBeNull()
    await expect(box(page, `Fork: ${F2}`)).not.toHaveAccessibleName(/decided/)
    await expect(page.getByRole('alert')).toHaveCount(0)
  } finally {
    owner.stop()
  }
})

test('a decision another page already made says nothing changed', async ({ browser }) => {
  const owner = agent()
  try {
    const url = owner.start('Twice', FILING)
    const [one, two] = [await browser.newPage(), await browser.newPage()]
    // The second page does not hear the first one's decision: it decides the same branch again.
    await two.route('**/events*', () => {})
    await one.goto(url)
    await two.goto(url)
    await decideOn(one, 'No', F2).click()
    await expect.poll(() => chosen(owner, 'f2')).toBe(1)
    await decideOn(two, 'No', F2).click()
    await expect(two.getByRole('alert')).toContainText('Nothing changed: the subject already holds this.')
  } finally {
    owner.stop()
  }
})

test('Done is off after Sent until anyone writes something new, the agent included, and says why', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Rounds', FILING))
    await decideOn(page, 'No', F2).click()
    await done(page).click()
    await expect(page.getByRole('status').filter({ hasText: 'Sent' })).toHaveText('Sent: the agent has this round')
    await expect(done(page)).toBeDisabled()
    await expect(done(page)).toHaveAccessibleDescription('Sent: the agent has this round')
    expect(owner.apply([{ type: 'set', path: 'o3.text', value: 'Manual filing, nightly' }]).code).toBe(0)
    await expect(box(page, 'Outcome: Manual filing, nightly')).toBeVisible()
    await expect(done(page)).toBeEnabled()
    await expect(page.getByRole('status').filter({ hasText: 'Sent' })).toHaveCount(0)
    const next = owner.wait(Number(owner.aplat(['show', 'filing']).json.lastDone))
    await done(page).click()
    expect((await next).code).toBe(0)

    // A decision on its way is not written yet, and the owner may refuse it: Done stays off until it holds it.
    const held = Promise.withResolvers<void>()
    await page.route('**/ops', async (route) => {
      await held.promise
      await route.continue()
    })
    await decideOn(page, 'Yes', F2).click()
    await expect(box(page, `Fork: ${F2}`)).toHaveAccessibleName(/decided: Yes/)
    await expect(done(page)).toBeDisabled()
    held.resolve()
    await expect(done(page)).toBeEnabled()
  } finally {
    owner.stop()
  }
})

test('an irreversible fork without a pre-mortem cannot be decided: its confirmation offers only Cancel', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('No pre-mortem', FILING))
    await decideOn(page, 'Yes', F3).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText('This fork has no pre-mortem yet.')
    await expect(confirm.getByRole('button')).toHaveText([/^Cancel/])
  } finally {
    owner.stop()
  }
})

test('before any Done there is nothing to send, and Done says so in words', async ({ page }) => {
  const owner = agent()
  try {
    // The page never hears the agent's entries, so the round holds nothing yet.
    await page.route('**/events*', () => {})
    await page.goto(owner.start('Nothing yet', FILING))
    await expect(done(page)).toBeDisabled()
    await expect(page.getByText('Nothing to send yet')).toBeVisible()
    await expect(done(page)).toHaveAccessibleDescription('Nothing to send yet')
  } finally {
    owner.stop()
  }
})

test('Tab reaches a fork, selects it, shows its Reopen, then its branches', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Keys', FILING))
    await decideOn(page, 'No', F2).click()
    const reopen = page.getByRole('button', { name: `Reopen “${F2}”` })
    const opacity = () => reopen.evaluate((el) => getComputedStyle(el).opacity)
    await page.getByRole('main', { name: 'Canvas' }).click({ position: { x: 5, y: 5 } })
    await expect.poll(opacity).toBe('0')

    const f2 = box(page, `Fork: ${F2}`)
    await f2.focus()
    await expect(page.locator('.react-flow__node.selected')).toHaveAttribute('data-id', 'f2')
    await expect.poll(opacity).toBe('1')
    const tab = async () => {
      await page.keyboard.press('Tab')
      return page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
    }
    // Reopen sits on the top border, so the focus meets it before the branches.
    expect(await tab()).toBe(`Reopen “${F2}”`)
    expect(await tab()).toBe(`Decide “Yes” on “${F2}”, rejected by the decision`)
    expect(await tab()).toBe(`“No”, decided, on “${F2}”`)
  } finally {
    owner.stop()
  }
})

test('on a narrow window Done still says what it does, and the counts stay in view', async ({ browser }) => {
  const owner = agent()
  const context = await browser.newContext({ viewport: { width: 640, height: 800 } })
  try {
    const page = await context.newPage()
    await page.goto(owner.start('Narrow', FILING))
    await expect(done(page)).toBeVisible()
    await expect(page.getByText('3 open')).toBeInViewport()
  } finally {
    await context.close()
    owner.stop()
  }
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`every control is at least 24 px, and the open count and Esc read at 4.5:1, ${colorScheme}`, async ({
    browser,
  }) => {
    const owner = agent()
    const context = await browser.newContext({ colorScheme, viewport: { width: 1440, height: 900 } })
    try {
      const page = await context.newPage()
      await page.goto(owner.start('Contrast', FILING))
      await expect(box(page, `Fork: ${F2}`)).toBeVisible()
      const chip = await legibility(page.getByText(/^\d+ open$/))
      expect(contrast(chip.ink, chip.ground)).toBeGreaterThanOrEqual(4.5)

      await decideOn(page, 'Yes', F3).click()
      const esc = await legibility(page.getByRole('alertdialog').locator('kbd'))
      expect(contrast(esc.ink, esc.ground)).toBeGreaterThanOrEqual(4.5)
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: /Cancel/ })
        .click()

      await decideOn(page, 'No', F2).click()
      await settled(page)
      const small = await page.getByRole('button').evaluateAll((all) =>
        all.flatMap((el) => {
          const r = el.getBoundingClientRect()
          return r.width < 24 || r.height < 24
            ? [`${el.getAttribute('aria-label') ?? el.textContent} ${r.width}x${r.height}`]
            : []
        }),
      )
      expect(small).toEqual([])
    } finally {
      await context.close()
      owner.stop()
    }
  })
}

test('a stopped page takes no decision, no Reopen and no Done', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Stopped', FILING))
    await decideOn(page, 'No', F2).click()
    await expect(page.getByRole('status').filter({ hasText: 'Decided' })).toBeVisible()
    expect(owner.aplat(['close', 'filing']).code).toBe(0)
    await expect(page.getByRole('alert').filter({ hasText: 'aplat stopped or restarted' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(decideOn(page, 'Yes', F2)).toBeDisabled()
    await expect(page.getByRole('button', { name: `Reopen “${F2}”` })).toBeDisabled()
    await expect(done(page)).toBeDisabled()
    await expect(done(page)).toHaveAccessibleDescription('This page can no longer change the subject')
  } finally {
    owner.stop()
  }
})
