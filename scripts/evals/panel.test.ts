import { afterAll, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runWithin } from './panel.ts'

const work = mkdtempSync(join(tmpdir(), 'aplat-panel-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

test('a judge past its timeout fails even when its wrapper left a child holding stdout open', async () => {
  const wrapper = join(work, 'judge')
  writeFileSync(wrapper, '#!/bin/sh\nsleep 60 &\nexec sleep 60\n')
  chmodSync(wrapper, 0o755)
  const started = Date.now()
  const failed = await runWithin([wrapper], '', work, 200).then(
    () => 'answered',
    (error: unknown) => String(error),
  )
  expect(failed).toContain('timed out')
  expect(Date.now() - started).toBeLessThan(3000)
})
