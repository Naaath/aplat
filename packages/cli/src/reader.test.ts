// A reader of a subject's files, `load`, against an owner that commits between its two reads: docs/format.md,
// "Commit protocol", step 7, "never runs ahead". node:fs is wrapped so the commit lands exactly there.
import { afterEach, expect, mock, test } from 'bun:test'
import * as fs from 'node:fs'
import { join } from 'node:path'
import { cleanup, temporary } from './testing.ts'

afterEach(cleanup)

// Runs once, right after the next file read returns: an owner commits between the reader's two reads.
let between: (() => void) | null = null
const { readFileSync } = fs
await mock.module('node:fs', () => ({
  ...fs,
  readFileSync: (...args: Parameters<typeof fs.readFileSync>) => {
    const read = readFileSync(...args)
    const commit = between
    between = null
    commit?.()
    return read
  },
}))
const { files, load, Owner } = await import('./store.ts')

test('a reader never sees the snapshot ahead of the log, whatever an owner commits between its two reads', () => {
  const dir = join(temporary(), 's')
  fs.mkdirSync(dir)
  fs.writeFileSync(files(dir).log, '')
  between = () => {
    const started = Owner.start(dir, 's')
    if (!started.ok) throw new Error('the owner did not start')
    started.owner.handle('agent:a', {
      key: 'k',
      base: 0,
      head: 0,
      ops: [{ type: 'set', path: 'title', value: 'Filing' }],
    })
    started.owner.close()
  }
  expect(load(dir)).toMatchObject({ ok: true })
  expect(between).toBeNull()
  expect(load(dir)).toMatchObject({ ok: true, log: [{ v: 1 }] })
})
