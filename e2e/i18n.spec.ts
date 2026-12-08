// Language switch: the page defaults to English under en-US, toggles live to French and persists across reloads (#123).
import { expect, test } from '@playwright/test'
import { agent, fork, outcome } from './owner.ts'
import { settled } from './page.ts'

test('switching language in the top bar updates the UI live to French and persists on reload', async ({ page }) => {
  const owner = agent()
  try {
    await page.goto(
      owner.start('Langue', [
        { type: 'create', id: 'o1', item: outcome('API filing') },
        { type: 'create', id: 'o2', item: outcome('Manual filing') },
        { type: 'create', id: 'f1', item: fork('Who files?', 'o1', 'o2') },
      ]),
    )
    await settled(page)
    await expect(page.getByRole('button', { name: /Done/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'To decide' })).toBeVisible()

    await page.getByRole('button', { name: /Switch language/ }).click()
    await expect(page.getByRole('button', { name: /Terminé/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'À décider' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Cadrage' })).toBeVisible()

    await page.reload()
    await settled(page)
    await expect(page.getByRole('button', { name: /Terminé/ })).toBeVisible()

    await page.getByRole('button', { name: /Changer de langue/ }).click()
    await expect(page.getByRole('button', { name: /Done/ })).toBeVisible()
  } finally {
    owner.stop()
  }
})
