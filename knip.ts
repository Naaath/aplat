import type { KnipConfig } from 'knip'

// Tests are entries too: `bun test` runs from mise, where knip's Bun plugin does not look.
const config: KnipConfig = {
  ignoreBinaries: ['java'],
  workspaces: {
    '.': {
      entry: ['scripts/**/*.test.ts', '!scripts/guards/fixtures/**'],
      project: ['*.ts', 'e2e/**/*.ts', 'scripts/**/*.ts', '!scripts/guards/fixtures/**'],
    },
    'packages/*': { entry: ['src/**/*.test.{ts,tsx}'], project: ['src/**/*.{ts,tsx}', '*.ts'] },
    // The CLI serves the UI's build (packages/ui/dist), which it finds through @aplat/ui, not by importing it.
    'packages/cli': {
      entry: ['src/**/*.test.ts'],
      project: ['src/**/*.ts'],
      ignoreDependencies: ['@aplat/ui'],
    },
  },
}

export default config
