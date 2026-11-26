import { expect, test } from '@playwright/test'

test('the page without its token says to open the URL aplat open printed', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Aplat')
  const main = page.getByRole('main', { name: 'Canvas' })
  await expect(main).toContainText('This page cannot open the subject')
  await expect(main).toContainText('the URL aplat open printed')
})
