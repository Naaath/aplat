// Where the page token goes once the page has read it: into the Bearer header of the owner's routes, nowhere else.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box, drag } from './page.ts'

type Sent = { url: string; headers: Record<string, string>; body: string | null }

test('the page token leaves the address bar, history and the DOM, and travels only as the Bearer header', async ({
  page,
}) => {
  const owner = agent()
  try {
    const url = owner.start('Token', [
      { type: 'create', id: 'o1', item: outcome('API filing') },
      { type: 'create', id: 'o2', item: outcome('Manual filing') },
      { type: 'create', id: 'f1', item: fork('Does every funder have an API?', 'o1', 'o2') },
    ])
    const token = new URL(url).hash.replace('#token=', '')
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    const sent: Sent[] = []
    page.on('request', async (request) =>
      sent.push({ url: request.url(), headers: await request.allHeaders(), body: request.postData() }),
    )
    const logged: string[] = []
    page.on('console', (message) => logged.push(message.text()))

    await page.goto(url)
    const api = box(page, 'Outcome: API filing')
    await expect(api).toBeVisible()
    // Every route: a move (POST /ops), an agent change (GET /events), the subject (GET /subject).
    await drag(page, 'Outcome: API filing', 80, 60)
    await expect.poll(() => sent.filter((one) => one.url.endsWith('/ops')).length).toBe(1)
    expect(owner.apply([{ type: 'set', path: 'o2.text', value: 'Manual filing on the portal' }]).code).toBe(0)
    await expect(box(page, 'Outcome: Manual filing on the portal')).toBeVisible()

    const kept = await page.evaluate(() => ({
      href: location.href,
      html: document.documentElement.outerHTML,
      local: JSON.stringify(localStorage),
      cookie: document.cookie,
      resources: performance.getEntriesByType('resource').map((entry) => entry.name),
    }))
    expect(kept.href).not.toContain('token')
    expect(kept.html).not.toContain(token)
    expect(kept.local).not.toContain(token)
    expect(kept.cookie).toBe('')
    expect(kept.resources.filter((name) => name.includes(token))).toEqual([])

    await page.goBack()
    await page.goForward()
    expect(page.url()).not.toContain('token')
    await page.reload()
    await expect(api).toBeVisible()
    expect(page.url()).not.toContain('token')

    const origin = new URL(url).origin
    expect(sent.filter((one) => new URL(one.url).origin !== origin)).toEqual([])
    expect(sent.filter((one) => one.url.includes(token) || one.body?.includes(token))).toEqual([])
    const elsewhere = sent.flatMap(({ url: where, headers }) =>
      Object.entries(headers).flatMap(([name, value]) =>
        name !== 'authorization' && value.includes(token) ? [`${new URL(where).pathname} ${name}`] : [],
      ),
    )
    expect(elsewhere).toEqual([])
    const bearer = new Set(
      sent.filter((one) => one.headers.authorization === `Bearer ${token}`).map((one) => new URL(one.url).pathname),
    )
    expect([...bearer].toSorted()).toEqual(['/events', '/ops', '/subject'])
    expect(logged.filter((line) => line.includes(token))).toEqual([])
  } finally {
    owner.stop()
  }
})
