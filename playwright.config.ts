import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'

const CI = !!process.env.CI

// Flows run against the built page served by `vite preview`: what the CLI will serve.
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  forbidOnly: CI,
  retries: 0,
  workers: CI ? 1 : 2,
  reporter: CI ? 'github' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:5181',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: 'bunx vite build --logLevel warn && bunx vite preview --host 127.0.0.1 --strictPort',
    cwd: 'packages/ui',
    url: 'http://127.0.0.1:5181',
    reuseExistingServer: !CI,
    timeout: 120_000,
  },
})
