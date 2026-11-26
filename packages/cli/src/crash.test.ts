// Crashes between the steps of the commit protocol, one per broken variant of formal/CommitProtocol.tla: the real
// command is killed at a step (APLAT_FAILPOINT), then the next command must find the promise the variant breaks kept.
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { cleanup, FILING, json, MAIN, workspace, type Workspace } from './testing.ts'

// Each test runs the real command several times: a loaded machine needs more than the default 5 s.
setDefaultTimeout(60_000)
afterEach(cleanup)

const ONE = json(FILING.slice(0, 1))

function started() {
  const w = workspace()
  w.aplat(['new', 's', '--title', 'Filing'])
  return w
}

const apply = (w: Workspace, env: Record<string, string> = {}, stdin = ONE) =>
  w.aplat(['apply', 's', '-', '--base', '1'], { stdin, env })

/** NoGapNoDuplicate: every complete line is the entry its position numbers. */
function versions(w: Workspace): number[] {
  return w
    .log('s')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line).v)
}

/** SnapshotNeverAhead: subject.json never holds a version the log lacks. */
function snapshotVersion(w: Workspace): number {
  return JSON.parse(readFileSync(join(w.subject('s'), 'subject.json'), 'utf8')).version
}

test('no-cut-on-start: a crash mid-append leaves a partial line, which the next owner cuts before appending', () => {
  const w = started()
  const crashed = apply(w, { APLAT_FAILPOINT: 'append-torn' })
  expect(crashed).toMatchObject({ signal: 'SIGKILL', out: '' })
  expect(w.log('s').endsWith('\n')).toBe(false)
  expect(snapshotVersion(w)).toBe(1)
  // Never answered, so never committed: the retry is a new entry.
  expect(apply(w)).toMatchObject({ code: 0, json: { v: 2 } })
  expect(w.log('s').endsWith('\n')).toBe(true)
  expect(versions(w)).toEqual([1, 2])
})

test('no-cut-back: a failed append is cut back to the last entry and answered io; the same request then commits', () => {
  const w = started()
  const before = w.log('s')
  const failed = apply(w, { APLAT_FAILPOINT: 'append-fails' })
  expect(failed).toMatchObject({
    code: 2,
    json: { error: 'io', hint: expect.stringContaining('send the same request again') },
  })
  expect(w.log('s')).toBe(before)
  expect(snapshotVersion(w)).toBe(1)
  expect(apply(w)).toMatchObject({ code: 0, json: { v: 2 } })
  expect(versions(w)).toEqual([1, 2])
})

test('no-cut-back, for real: a write past the file size limit is cut back too', () => {
  const w = started()
  const log = join(w.subject('s'), 'log.jsonl')
  const limit = Math.ceil(statSync(log).size / 1024) + 1
  const big = json([{ type: 'create', id: 'o1', item: { kind: 'outcome', text: 'x'.repeat(4096) } }])
  const script = `trap '' XFSZ; ulimit -f ${limit}; exec "${process.execPath}" "${MAIN}" apply s - --base 1`
  const run = Bun.spawnSync(['bash', '-c', script], {
    cwd: w.repo,
    stdin: Buffer.from(big),
    env: { ...process.env, HOME: w.home },
  })
  expect(JSON.parse(run.stdout.toString())).toMatchObject({ error: 'io' })
  expect(versions(w)).toEqual([1])
  expect(w.log('s').endsWith('\n')).toBe(true)
  expect(apply(w)).toMatchObject({ code: 0, json: { v: 2 } })
})

test('no-key-lookup: an entry flushed just before a crash is committed, and the retry gets it back without a second', () => {
  const w = started()
  expect(apply(w, { APLAT_FAILPOINT: 'after-append' })).toMatchObject({ signal: 'SIGKILL', out: '' })
  expect(versions(w)).toEqual([1, 2])
  // The kernel dropped the dead owner's lock: the retry gets it at once.
  const retry = apply(w, { APLAT_LOCK_WAIT_MS: '0' })
  expect(retry).toMatchObject({ code: 0, json: { v: 2, replayed: true } })
  expect(versions(w)).toEqual([1, 2])
})

test('snapshot-first and swap-5-6: a crash before or during the snapshot loses no entry, and the snapshot never runs ahead', () => {
  for (const point of ['before-snapshot', 'mid-snapshot']) {
    const w = started()
    expect(apply(w, { APLAT_FAILPOINT: point })).toMatchObject({ signal: 'SIGKILL' })
    expect(versions(w)).toEqual([1, 2])
    expect(snapshotVersion(w)).toBe(1)
    expect(w.aplat(['show', 's']).json).toMatchObject({ version: 2, subject: { items: { o3: { kind: 'outcome' } } } })
    expect(w.aplat(['validate', 's'])).toMatchObject({ code: 0, json: { version: 2 } })
    expect(apply(w)).toMatchObject({ code: 0, json: { v: 2, replayed: true } })
    expect(snapshotVersion(w)).toBe(2)
  }
})

test('trust-snapshot: a snapshot edited by hand stops the owner with edited and the paths that differ', () => {
  const w = started()
  const snapshot = join(w.subject('s'), 'subject.json')
  writeFileSync(snapshot, readFileSync(snapshot, 'utf8').replace('"Filing"', '"Hand edited"'))
  const refused = apply(w)
  expect(refused).toMatchObject({
    code: 2,
    json: { error: 'edited', detail: { file: 'subject.json', paths: ['title'] } },
  })
  expect(w.aplat(['validate', 's'])).toMatchObject({ code: 2, json: { error: 'edited' } })
  expect(versions(w)).toEqual([1])
})

test('trust-snapshot: a missing or broken snapshot is rebuilt from the log', () => {
  const w = started()
  const snapshot = join(w.subject('s'), 'subject.json')
  writeFileSync(snapshot, '{"formatVersion": 1, "vers')
  expect(apply(w)).toMatchObject({ code: 0, json: { v: 2 } })
  expect(snapshotVersion(w)).toBe(2)
  Bun.spawnSync(['rm', snapshot])
  expect(existsSync(snapshot)).toBe(false)
  expect(w.aplat(['apply', 's', '-', '--base', '2'], { stdin: json(FILING.slice(1, 2)) })).toMatchObject({
    code: 0,
    json: { v: 3 },
  })
  expect(snapshotVersion(w)).toBe(3)
})

test('a log line edited by hand stops the owner with edited and the line', () => {
  const w = started()
  writeFileSync(join(w.subject('s'), 'log.jsonl'), w.log('s').replace('"v":1', '"v":5'))
  expect(apply(w)).toMatchObject({ code: 2, json: { error: 'edited', detail: { file: 'log.jsonl', line: 1 } } })
})

test('pid-lock: a held lock answers locked once the wait is over, and a killed holder frees it at once', async () => {
  const w = started()
  const flock = join(import.meta.dir, 'flock.ts')
  const lock = join(w.subject('s'), 'lock')
  const holder = Bun.spawn(
    [
      process.execPath,
      '-e',
      `import { tryLock } from '${flock}'; console.log(tryLock('${lock}') === null ? 'busy' : 'held'); await Bun.stdin.text()`,
    ],
    { stdin: 'pipe', stdout: 'pipe' },
  )
  const reader = holder.stdout.getReader()
  expect(new TextDecoder().decode((await reader.read()).value)).toBe('held\n')
  const locked = apply(w, { APLAT_LOCK_WAIT_MS: '50' })
  expect(locked).toMatchObject({ code: 2, json: { error: 'locked', hint: expect.any(String) } })
  holder.kill('SIGKILL')
  await holder.exited
  expect(apply(w, { APLAT_LOCK_WAIT_MS: '0' })).toMatchObject({ code: 0, json: { v: 2 } })
})

test('a temporary snapshot a crash left behind does not stop the next owner', () => {
  const w = started()
  apply(w, { APLAT_FAILPOINT: 'mid-snapshot' })
  expect(readdirSync(w.subject('s')).some((file) => file.endsWith('.tmp'))).toBe(true)
  expect(w.aplat(['apply', 's', '-', '--base', '2'], { stdin: json(FILING.slice(1, 2)) })).toMatchObject({
    code: 0,
    json: { v: 3 },
  })
})

test('trust-snapshot: a snapshot that lacks a field the format always writes counts as edited, even where it is null', () => {
  const w = started()
  apply(w)
  const snapshot = join(w.subject('s'), 'subject.json')
  const subject = JSON.parse(readFileSync(snapshot, 'utf8'))
  delete subject.items.o3.at
  writeFileSync(snapshot, JSON.stringify(subject))
  expect(w.aplat(['validate', 's'])).toMatchObject({
    code: 2,
    json: { error: 'edited', detail: { file: 'subject.json', paths: ['o3.at'] } },
  })
})

test('snapshot-first: a snapshot ahead of the log is edited at its version, whatever else it holds', () => {
  const w = started()
  const snapshot = join(w.subject('s'), 'subject.json')
  // What a snapshot written before its entry would hold: the next version, with that entry's change.
  const ahead = { ...JSON.parse(readFileSync(snapshot, 'utf8')), version: 2, title: 'Never committed' }
  writeFileSync(snapshot, JSON.stringify(ahead))
  expect(w.aplat(['validate', 's'])).toMatchObject({
    code: 2,
    json: { error: 'edited', detail: { file: 'subject.json', paths: ['version'] } },
  })
})
