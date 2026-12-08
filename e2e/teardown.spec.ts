// Playwright teardown project: reaps any `aplat serve` owners left behind by crashed or killed E2E workers (#121).
import { test } from '@playwright/test'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { reapRoot } from './owner.ts'

test('reap leaked e2e owners', () => {
  const runRoot = process.env.APLAT_E2E_RUN_ROOT
  if (!runRoot || !existsSync(runRoot)) return
  for (const entry of readdirSync(runRoot, { withFileTypes: true })) {
    if (entry.isDirectory()) reapRoot(join(runRoot, entry.name))
  }
  rmSync(runRoot, { recursive: true, force: true })
})
