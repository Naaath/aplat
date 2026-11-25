import type { KnipConfig } from 'knip'

// Tests are entries too: `bun test` runs from mise, where knip's Bun plugin does not look.
const config: KnipConfig = {
  // scripts/tla.ts runs java from the tools of the mise task `tla`, not from a package.
  ignoreBinaries: ['java'],
  workspaces: {
    '.': {
      entry: ['scripts/**/*.test.ts'],
      project: ['*.ts', 'e2e/**/*.ts', 'scripts/**/*.ts', '!scripts/guards/fixtures/**'],
    },
    'packages/*': { entry: ['src/**/*.test.{ts,tsx}'], project: ['src/**/*.{ts,tsx}', '*.ts'] },
  },
}

export default config
