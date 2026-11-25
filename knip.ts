import type { KnipConfig } from 'knip'

// Each package's entry is its package.json `exports`; knip reads it, and the Vite, Playwright
// and mise plugins add their own entries. Tests are entries too: `bun test` runs from mise,
// where knip's Bun plugin does not look.
const config: KnipConfig = {
  workspaces: {
    '.': {
      entry: ['scripts/**/*.test.ts'],
      project: ['*.ts', 'e2e/**/*.ts', 'scripts/**/*.ts', '!scripts/guards/fixtures/**'],
    },
    'packages/*': { entry: ['src/**/*.test.{ts,tsx}'], project: ['src/**/*.{ts,tsx}', '*.ts'] },
  },
}

export default config
