import { expect, test } from '@playwright/test'

test('the canvas opens', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Aplat')
  await expect(page.getByRole('main', { name: 'Canvas' })).toBeVisible()
})
