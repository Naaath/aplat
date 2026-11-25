import type { KnipConfig } from 'knip'

// Each package's entry is its package.json `exports`; knip reads it, and the Vite and
// Playwright plugins add their own entries.
const config: KnipConfig = {
  workspaces: {
    '.': { project: ['*.ts', 'e2e/**/*.ts'] },
    'packages/*': { project: ['src/**/*.{ts,tsx}', '*.ts'] },
  },
}

export default config
