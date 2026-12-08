import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'

const CI = !!process.env.CI

const freePort = () =>
  new Promise<number>((done, fail) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') return fail(new Error('no TCP port to serve the page on'))
      server.close(() => done(address.port))
    })
  })

// Each run builds its own checkout's page and serves it on a port of its own: never a stale build, never another
// worktree's. Workers load this file again and inherit the runner's environment, so they read the same port.
process.env.APLAT_E2E_PORT ??= String(await freePort())
process.env.APLAT_E2E_RUN_ROOT ??= mkdtempSync(join(tmpdir(), 'aplat-e2e-run-'))
const port = process.env.APLAT_E2E_PORT
const url = `http://127.0.0.1:${port}`

// Flows run against the built page served by `vite preview`: what the CLI will serve.
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  forbidOnly: CI,
  retries: 0,
  workers: CI ? 1 : 2,
  reporter: CI ? 'github' : 'list',
  use: {
    baseURL: url,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'teardown', testMatch: /teardown\.spec\.ts$/ },
    {
      name: 'chromium',
      testIgnore: /teardown\.spec\.ts$/,
      teardown: 'teardown',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: `bunx vite build --logLevel warn && bunx vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: 'packages/ui',
    url,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
