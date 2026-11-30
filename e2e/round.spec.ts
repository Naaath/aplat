// A round, as the user plays it on the page against a real owner: decide, see what falls, reopen, decide again,
// and hand the round to the agent, whose `aplat wait` returns and whose `aplat report` reads the decisions.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'

const F1 = 'Does the filing leave without a manual step?'
const F2 = 'Does every funder have an API?'
const PREMORTEM = 'Six months on, incomplete files went out, because nothing checked them first.'

const FILING = [
  { type: 'create', id: 'o1', item: outcome('API filing') },
  { type: 'create', id: 'o2', item: outcome('Batch filing') },
  { type: 'create', id: 'o3', item: outcome('Manual filing on the portal') },
  { type: 'create', id: 'f2', item: fork(F2, 'o1', 'o2', { recommended: 0 }) },
  { type: 'create', id: 'f1', item: fork(F1, 'f2', 'o3', { irreversible: true, premortem: PREMORTEM }) },
  { type: 'create', id: 'n1', item: { kind: 'note', text: 'Two funders out of five publish an API.', on: 'o1' } },
]

const box = (page: Page, name: string) => page.getByRole('group', { name: new RegExp(`^${name}`) })
const decideOn = (page: Page, label: string, question: string) =>
  page.getByRole('button', { name: `Decide “${label}” on “${question}”`, exact: false })

// WCAG relative luminance of a computed `rgb(...)` colour.
const luminance = (rgb: string) => {
  const [r = 0, g = 0, b = 0] = (rgb.match(/[\d.]+/g) ?? []).map((c) => {
    const s = Number(c) / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * How a box looks: its fill, its border, and its text's contrast on the canvas behind it. An outcome's outline is
 * its triangle, drawn as a shape: its fill and its outline are the shape's.
 */
async function look(page: Page, target: Locator) {
  const canvas = await page.getByRole('main', { name: 'Canvas' }).evaluate((el) => getComputedStyle(el).backgroundColor)
  const style = await target.locator(':scope > div').evaluate((el) => {
    const s = getComputedStyle(el)
    const shape = el.querySelector('svg polygon')
    if (!shape) return { fill: s.backgroundColor, border: s.borderTopStyle, ink: s.color }
    const outline = getComputedStyle(shape)
    const fill = outline.fill === 'transparent' || outline.fill === 'none' ? 'rgba(0, 0, 0, 0)' : outline.fill
    return { fill, border: outline.strokeDasharray === 'none' ? 'solid' : 'dashed', ink: s.color }
  })
  const [hi, lo] = [luminance(style.ink), luminance(canvas)].toSorted((a, b) => b - a)
  return { fill: style.fill, border: style.border, contrast: ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05) }
}

test('the user decides, sees what falls grey, reopens, decides again and hands the round to the agent', async ({
  page,
}) => {
  const owner = agent()
  try {
    // Wide enough for the whole subject at 100% between the two columns, where notes are drawn.
    await page.setViewportSize({ width: 1800, height: 900 })
    await page.goto(owner.start('Automatic filing', FILING))
    await expect(page).toHaveTitle('Automatic filing · Aplat')
    await expect(box(page, `Outcome: API filing`)).toBeVisible()

    // An irreversible fork takes a second gesture, which quotes its pre-mortem.
    await decideOn(page, 'No', F1).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText(PREMORTEM)
    await confirm.getByRole('button', { name: 'Decide “No”' }).click()
    await expect(confirm).toBeHidden()
    await expect(page.getByRole('status').filter({ hasText: 'Decided “' })).toHaveText(
      `Decided “${F1}”: No. 2 outcomes rejected. Everything is decided: Manual filing on the portal.`,
    )

    // What falls recedes by shape and fill, and its text stays readable. Polled: the fill eases over 120 ms.
    const api = box(page, 'Outcome: API filing')
    await expect(api).toHaveAccessibleName(/rejected/)
    // An outcome is the decision tree's triangle, not a box.
    await expect(api.locator('svg polygon')).toHaveCount(1)
    await expect.poll(() => look(page, api)).toMatchObject({ fill: 'rgba(0, 0, 0, 0)', border: 'dashed' })
    expect((await look(page, api)).contrast).toBeGreaterThanOrEqual(4.5)
    await expect.poll(() => look(page, box(page, 'Outcome: Manual filing'))).toMatchObject({ border: 'solid' })
    // A note falls with the box it is attached to.
    const note = box(page, 'Note: Two funders')
    await expect.poll(() => look(page, note)).toMatchObject({ fill: 'rgba(0, 0, 0, 0)', border: 'dashed' })

    // Reopen shows on the fork the user looks at: polled on its computed opacity, since a click lands even at 0.
    const reopen = page.getByRole('button', { name: `Reopen “${F1}”` })
    await box(page, `Fork: ${F1}`).focus()
    await expect.poll(() => reopen.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    await reopen.click()
    await expect(api).not.toHaveAccessibleName(/rejected/)
    await expect.poll(() => look(page, api)).toMatchObject({ border: 'solid' })

    await decideOn(page, 'Yes', F1).click()
    await confirm.getByRole('button', { name: 'Decide “Yes”' }).click()
    // The recommendation is shown, never applied: the user still decides f2.
    await expect(decideOn(page, 'Yes', F2)).toHaveAccessibleName(/recommended by the agent/)
    await decideOn(page, 'Yes', F2).click()
    await expect(box(page, 'Outcome: Batch filing')).toHaveAccessibleName(/rejected/)
    await expect(page.getByRole('banner').getByText('Everything is decided')).toBeVisible()

    const waiting = owner.wait(0)
    await page.getByRole('button', { name: 'Done · send this round to the agent' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Sent' })).toHaveText('Sent: the agent has this round')
    const done = await waiting
    expect(done).toMatchObject({ code: 0, json: { done: expect.any(Number) } })
    const report = owner.aplat(['report', 'filing', '--round', String(done.json.done)])
    expect(report.json.decisions).toEqual([
      { fork: 'f1', chosen: 0, label: 'Yes' },
      { fork: 'f2', chosen: 0, label: 'Yes' },
    ])
  } finally {
    owner.stop()
  }
})

test('a refused decision says why in plain words with the hint, and the canvas keeps the subject as it is', async ({
  page,
}) => {
  const owner = agent()
  try {
    // The page is kept from hearing the agent, so it decides on the version it loaded: the owner's conflict is real.
    await page.route('**/events*', () => {})
    await page.goto(owner.start('Automatic filing', FILING))
    await expect(box(page, `Fork: ${F2}`)).toBeVisible()
    const renamed = 'Does each funder expose an API?'
    expect(owner.apply([{ type: 'set', path: 'f2.text', value: renamed }]).code).toBe(0)
    await decideOn(page, 'No', F2).click()
    const alert = page.getByRole('alert')
    await expect(alert).toContainText(`The agent changed “${renamed}”`)
    await expect(alert).toContainText('while your change was on its way, so yours was not applied')
    await expect(alert).toContainText(`changed “${renamed}” in entry`)
    // The canvas reloaded the agent's version and never claimed the decision.
    await expect(box(page, `Fork: ${renamed}`)).not.toHaveAccessibleName(/decided/)
    await expect(page.getByRole('status').filter({ hasText: 'decided' })).toHaveText(
      `Not decided: “${F2}” stays as it was.`,
    )

    // The refusal stays while the user goes on; only Dismiss or another refusal replaces it.
    await decideOn(page, 'Yes', renamed).click()
    await expect(box(page, `Fork: ${renamed}`)).toHaveAccessibleName(/decided: Yes/)
    await expect(page.getByRole('status').filter({ hasText: 'Decided “' })).toContainText(`Decided “${renamed}”: Yes`)
    await expect(alert).toBeVisible()
    await alert.getByRole('button', { name: 'Dismiss' }).click()
    await expect(alert).toBeHidden()
  } finally {
    owner.stop()
  }
})
