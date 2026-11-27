// The page and its owner, when things go wrong: the owner restarts, forgets the page's token, refuses a drag; a
// browser without async iteration of streams or without site data. The page never loses a gesture silently.
import { expect, test, type Page } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, drag } from './page.ts'

const F1 = 'Does every funder have an API?'
const FILING = [
  { type: 'create', id: 'o1', item: outcome('API filing') },
  { type: 'create', id: 'o2', item: outcome('Manual filing') },
  { type: 'create', id: 'o3', item: outcome('Batch filing') },
  { type: 'create', id: 'f2', item: fork('Do we batch the rest?', 'o3', 'o2') },
  { type: 'create', id: 'f1', item: fork(F1, 'o1', 'f2') },
]
const TOKEN = {
  error: 'forbidden',
  detail: { reason: 'token' },
  hint: 'Send Authorization: Bearer <token>: the page token from the URL, or the agent token of server.json.',
}

const stopped = (page: Page) => page.getByRole('alert').filter({ hasText: 'aplat stopped or restarted' })

/** Where a box sits on the canvas, whatever the view. */
const placed = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`).getAttribute('style')

test('the owner restarts: the page stops, says how to get back, lists the move it could not save, and takes no more', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Restart', FILING))
    await expect(box(page, 'Outcome: API filing')).toBeVisible()
    expect(owner.aplat(['close', 'filing']).code).toBe(0)
    await expect(page.getByRole('status').filter({ hasText: 'connection to aplat dropped' })).toBeVisible()
    await drag(page, 'Outcome: API filing', 120, 60)

    await expect(stopped(page)).toBeVisible({ timeout: 15_000 })
    await expect(stopped(page)).toContainText('Run aplat open filing again and open the new URL it prints.')
    await expect(stopped(page)).toContainText('Not saved:Move “API filing”')
    // The notice sits above the canvas, never over a box.
    const notice = await stopped(page).boundingBox()
    const canvas = await page.getByRole('main', { name: 'Canvas' }).boundingBox()
    expect(canvas?.y).toBeGreaterThanOrEqual((notice?.y ?? Infinity) + (notice?.height ?? 0))
    await expect(box(page, 'Outcome: API filing')).toBeInViewport()
    // The page no longer moves a box, and asks before it is left with a gesture unsaved.
    const still = await placed(page, 'o1')
    await drag(page, 'Outcome: API filing', 80, 80)
    expect(await placed(page, 'o1')).toBe(still)
    const asked = page.waitForEvent('dialog')
    await page.close({ runBeforeUnload: true })
    expect((await asked).type()).toBe('beforeunload')
  } finally {
    owner.stop()
  }
})

test('a token the owner no longer knows stops the page on a reload', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Stale token', FILING))
    await expect(box(page, 'Outcome: API filing')).toBeVisible()
    // A real stale token: the one this tab keeps, refused by the owner on reload.
    await page.evaluate(() => sessionStorage.setItem('aplat.token', 'a-token-from-an-older-owner'))
    await page.reload()
    await expect(stopped(page)).toBeVisible()
    await expect(stopped(page)).toContainText(
      'Run aplat open with the name of this subject again and open the new URL it prints.',
    )
    await expect(stopped(page)).toContainText('Everything you did on this page was saved.')
  } finally {
    owner.stop()
  }
})

test('a gesture the owner never answers is sent again, then the page stops and lists it unsaved', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Hung', FILING))
    await expect(box(page, 'Outcome: API filing')).toBeVisible()
    const keys: string[] = []
    await page.route('**/ops', (route) => {
      keys.push(String(route.request().postDataJSON().key))
    })
    await page.clock.install()
    await page.getByRole('button', { name: `Decide “No” on “${F1}”` }).click()
    // The route sees a request only if its timeout has not fired yet, and one clock jump fires it a task after the
    // send: wait for each request before the jump that times it out.
    await expect.poll(() => keys.length).toBe(1)
    await page.clock.runFor(10_000)
    await expect.poll(() => keys.length).toBe(2)
    await page.clock.runFor(90_000)
    await expect(stopped(page)).toContainText(`Not saved:Decide “No” on “${F1}”`)
    expect(new Set(keys).size).toBe(1)
  } finally {
    owner.stop()
  }
})

test('an owner that stops answering while the stream lives is said at its first timeout, long before the page stops', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Hung, said', FILING))
    await expect(box(page, 'Outcome: API filing')).toBeVisible()
    await page.route('**/ops', () => {})
    await page.clock.install()
    await page.getByRole('button', { name: `Decide “No” on “${F1}”` }).click()
    await page.clock.runFor(10_500)
    await expect(page.getByRole('status').filter({ hasText: 'not answering' })).toHaveText(
      'aplat is not answering. Trying again… One change waits to be sent.',
    )
    await expect(stopped(page)).toHaveCount(0)
  } finally {
    owner.stop()
  }
})

test('a stream the owner refuses mid-session stops the page without retrying', async ({ page }) => {
  const owner = agent()
  try {
    const url = owner.start('Stream refused', FILING)
    // The owner's real answer to a stale token, played on the stream's reconnection: a real one needs a token
    // the page holds in memory to change, which only a restart does, and a restart also changes the port.
    let opened = 0
    await page.route('**/events*', (route) =>
      opened++ === 0 ? route.continue() : route.fulfill({ status: 401, json: TOKEN }),
    )
    await page.goto(url)
    await expect(box(page, 'Outcome: API filing')).toBeVisible()
    expect(owner.aplat(['close', 'filing']).code).toBe(0)
    await expect(stopped(page)).toBeVisible({ timeout: 5_000 })
    expect(opened).toBe(2)
  } finally {
    owner.stop()
  }
})

test('a browser that cannot iterate a stream still follows the agent live', async ({ page }) => {
  const owner = agent()
  try {
    await page.addInitScript(() => Reflect.deleteProperty(ReadableStream.prototype, Symbol.asyncIterator))
    await page.goto(owner.start('Safari', FILING))
    await expect(box(page, 'Outcome: API filing')).toBeVisible()
    expect(owner.apply([{ type: 'set', path: 'o2.text', value: 'Manual filing on the portal' }]).code).toBe(0)
    await expect(box(page, 'Outcome: Manual filing on the portal')).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: 'connection' })).toHaveCount(0)
  } finally {
    owner.stop()
  }
})

test('a drag places every unplaced box where it is drawn, so a reload moves nothing', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Drag', FILING))
    await expect(box(page, 'Outcome: Batch filing')).toBeVisible()
    const version = Number(owner.aplat(['show', 'filing']).json.version)
    await drag(page, 'Outcome: Batch filing', 140, 60)
    await expect.poll(() => owner.aplat(['show', 'filing']).json.version).toBe(version + 1)
    const ids = ['f1', 'f2', 'o1', 'o2', 'o3']
    const before = await Promise.all(ids.map((id) => placed(page, id)))
    await page.reload()
    await expect(box(page, 'Outcome: Batch filing')).toBeVisible()
    expect(await Promise.all(ids.map((id) => placed(page, id)))).toEqual(before)
  } finally {
    owner.stop()
  }
})

test('a drag the owner refuses puts the box back and says why until dismissed', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(owner.start('Drag refused', FILING))
    await expect(box(page, 'Outcome: Batch filing')).toBeVisible()
    const before = await placed(page, 'o3')
    // No real request can make the owner refuse a move: positions never conflict. Its refusal is played here.
    await page.route('**/ops', (route) =>
      route.fulfill({
        status: 409,
        json: { error: 'invalid', detail: { reason: 'wrong-value', op: 0 }, hint: 'at is a point.' },
      }),
    )
    await drag(page, 'Outcome: Batch filing', 140, 60)
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('aplat refused this change')
    await expect.poll(() => placed(page, 'o3')).toBe(before)
    await page.waitForTimeout(500)
    await expect(alert).toBeVisible()
    await alert.getByRole('button', { name: 'Dismiss' }).click()
    await expect(alert).toBeHidden()
  } finally {
    owner.stop()
  }
})

test('a browser that blocks site data still opens the page, and drops the token from the address bar', async ({
  page,
}) => {
  const owner = agent()
  try {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'sessionStorage', {
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError')
        },
      })
    })
    await page.goto(owner.start('Blocked', FILING))
    await expect(box(page, 'Outcome: API filing')).toBeVisible()
    expect(page.url()).not.toContain('token')
    expect(owner.apply([{ type: 'set', path: 'o2.text', value: 'Manual filing on the portal' }]).code).toBe(0)
    await expect(box(page, 'Outcome: Manual filing on the portal')).toBeVisible()
  } finally {
    owner.stop()
  }
})
