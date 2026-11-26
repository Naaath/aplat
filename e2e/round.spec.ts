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

/** How a box looks: its fill, its border, and its text's contrast on the canvas behind it. */
async function look(page: Page, target: Locator) {
  const canvas = await page.getByRole('main', { name: 'Canvas' }).evaluate((el) => getComputedStyle(el).backgroundColor)
  const style = await target.locator(':scope > div').evaluate((el) => {
    const s = getComputedStyle(el)
    return { fill: s.backgroundColor, border: s.borderTopStyle, ink: s.color }
  })
  const [hi, lo] = [luminance(style.ink), luminance(canvas)].toSorted((a, b) => b - a)
  return { fill: style.fill, border: style.border, contrast: ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05) }
}

test('the user decides, sees what falls grey, reopens, decides again and hands the round to the agent', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Automatic filing', FILING))
    await expect(page).toHaveTitle('Automatic filing · Aplat')
    await expect(box(page, `Outcome: API filing`)).toBeVisible()

    // An irreversible fork takes a second gesture, which quotes its pre-mortem.
    await decideOn(page, 'No', F1).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText(PREMORTEM)
    await confirm.getByRole('button', { name: 'Decide “No”' }).click()
    await expect(confirm).toBeHidden()
    await expect(page.getByRole('status').filter({ hasText: 'Decided' })).toHaveText(
      `Decided “${F1}”: No. 2 outcomes rejected.`,
    )

    // What falls recedes by shape and fill, and its text stays readable. Polled: the fill eases over 120 ms.
    const api = box(page, 'Outcome: API filing')
    await expect(api).toHaveAccessibleName(/rejected/)
    await expect.poll(() => look(page, api)).toMatchObject({ fill: 'rgba(0, 0, 0, 0)', border: 'dashed' })
    expect((await look(page, api)).contrast).toBeGreaterThanOrEqual(4.5)
    await expect.poll(() => look(page, box(page, 'Outcome: Manual filing'))).toMatchObject({ border: 'solid' })

    await box(page, `Fork: ${F1}`).hover()
    await page.getByRole('button', { name: `Reopen “${F1}”` }).click()
    await expect(api).not.toHaveAccessibleName(/rejected/)
    await expect.poll(() => look(page, api)).toMatchObject({ border: 'solid' })

    await decideOn(page, 'Yes', F1).click()
    await confirm.getByRole('button', { name: 'Decide “Yes”' }).click()
    // The recommendation is shown, never applied: the user still decides f2.
    await expect(decideOn(page, 'Yes', F2)).toHaveAccessibleName(/recommended by the agent/)
    await decideOn(page, 'Yes', F2).click()
    await expect(box(page, 'Outcome: Batch filing')).toHaveAccessibleName(/rejected/)
    await expect(page.getByText('Everything is decided')).toBeVisible()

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
    await page.goto(owner.start('Automatic filing', FILING))
    const hint = 'agent:agent changed f2 in entry 3, after your base: run aplat show filing, re-plan on version 3.'
    await page.route('**/ops', (route) =>
      route.fulfill({
        status: 409,
        json: { error: 'conflict', detail: { item: 'f2', v: 3, actor: 'agent:agent' }, hint },
      }),
    )
    await decideOn(page, 'No', F2).click()
    const alert = page.getByRole('alert')
    await expect(alert).toContainText(`The agent changed “${F2}” (entry 3) while your change was on its way`)
    await expect(alert).toContainText(hint)
    await expect(box(page, `Fork: ${F2}`)).not.toHaveAccessibleName(/decided/)
    await alert.getByRole('button', { name: 'Dismiss' }).click()
    await expect(alert).toBeHidden()
  } finally {
    owner.stop()
  }
})
