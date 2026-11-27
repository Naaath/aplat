import { afterAll, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { runWithin, type Said } from './panel.ts'

const work = mkdtempSync(join(tmpdir(), 'aplat-panel-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

const script = (name: string, body: string) => {
  writeFileSync(join(work, name), `#!/bin/sh\n${body}\n`)
  chmodSync(join(work, name), 0o755)
}

test('a judge past its timeout fails even when its wrapper left a child holding stdout open', async () => {
  script('judge', 'sleep 60 &\nexec sleep 60')
  const started = Date.now()
  const failed = await runWithin([join(work, 'judge')], '', work, 200).then(
    () => 'answered',
    (error: unknown) => String(error),
  )
  expect(failed).toContain('timed out')
  expect(Date.now() - started).toBeLessThan(3000)
})

test('each judge says why; a judge whose answer lacks a why counts as unknown and says its answer is malformed', async () => {
  const full = { answer: 'yes', quote: 'The facts come out even.', why: 'The message names the values at stake.' }
  script(
    'codex',
    `while [ "$1" != -o ]; do shift; done\necho '${JSON.stringify(full)}' > "$2"\necho '{"type":"turn.completed","usage":{}}'`,
  )
  script('claude', `echo '${JSON.stringify({ total_cost_usd: 0, structured_output: { answer: 'yes', quote: 'q' } })}'`)
  // Bun looks commands up on the PATH it started with: the panel runs in a child that starts with the fakes first.
  const asked = Bun.spawnSync(
    [
      'bun',
      '-e',
      `console.log(JSON.stringify(await (await import('${join(import.meta.dir, 'panel.ts')}')).askPanel('?')))`,
    ],
    { env: { ...process.env, PATH: `${work}:${process.env.PATH}` } },
  )
  const panel: Said[] = JSON.parse(asked.stdout.toString())
  expect(panel.map(({ answer, why }) => ({ answer, why }))).toEqual([
    { answer: 'yes', why: full.why },
    { answer: 'unknown', why: '' },
    { answer: 'unknown', why: '' },
  ])
  expect(panel[1]?.error).toContain('malformed answer')
})
