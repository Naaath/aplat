// Who created each note and danger, so the user tells the agent's claims from their own.
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { box } from './page.ts'

const NOTE = 'Two funders out of five publish an API.'
const DANGER = 'The rate limit is five calls a minute.'

test('a note says the agent created it, a danger the user created says you did', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Creators', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Batch filing') },
        { type: 'create', id: 'f1', item: fork('Does every funder have an API?', 'o1', 'o2') },
        { type: 'create', id: 'n1', item: { kind: 'note', text: NOTE, on: 'f1' } },
      ]),
    )
    const note = box(page, `Note: ${NOTE}`)
    await expect(note).toHaveAccessibleName(/by the agent/)
    await expect(note.getByText('by the agent')).toBeVisible()

    // No gesture creates a danger yet: the page posts the user's operation to the owner as a gesture would.
    const saved = await page.evaluate(async (text) => {
      const authorization = `Bearer ${sessionStorage.getItem('aplat.token')}`
      const { subject } = await (await fetch('/subject', { headers: { authorization } })).json()
      const ops = [{ type: 'create', id: 'd1', item: { kind: 'danger', text, on: 'f1' } }]
      const body = JSON.stringify({ key: crypto.randomUUID(), base: subject.version, head: 0, ops })
      const posted = await fetch('/ops', {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json' },
        body,
      })
      return posted.ok
    }, DANGER)
    expect(saved).toBe(true)
    const danger = box(page, `Danger: ${DANGER}`)
    await expect(danger).toHaveAccessibleName(/by you/)
    await expect(danger.getByText('by you')).toBeVisible()
  } finally {
    owner.stop()
  }
})
