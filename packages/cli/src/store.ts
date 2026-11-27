// A subject's files and its owner: docs/format.md, "The log", "Idempotency" and "Commit protocol".
import {
  broken,
  closes,
  evaluate,
  FORMAT_VERSION,
  replay,
  warnings,
  type Actor,
  type Json,
  type Subject,
  type Warning,
} from '@aplat/engine'
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  truncateSync,
  writeSync,
} from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { canonical, isRecord, sha256 } from './canonical.ts'
import { malformed, refusedBy, type Refused } from './errors.ts'
import { tryLock, unlock } from './flock.ts'
import { deepIssue, issuesOf, RequestBody, Stored, tooDeep } from './schema.ts'

export const files = (dir: string) => ({
  log: join(dir, 'log.jsonl'),
  snapshot: join(dir, 'subject.json'),
  lock: join(dir, 'lock'),
  requests: join(dir, 'requests.jsonl'),
  server: join(dir, 'server.json'),
  opener: join(dir, 'open.html'),
})

/**
 * Crash points for the tests of the commit protocol, named after the steps of formal/CommitProtocol.tla.
 * `APLAT_FAILPOINT=<name>` kills the process there, as a crash would; `append-fails` makes the append fail instead,
 * and `cut-fails` makes the append fail and then its cut-back.
 */
type Failpoint = 'append-torn' | 'append-fails' | 'cut-fails' | 'after-append' | 'before-snapshot' | 'mid-snapshot'

const FAILING: readonly Failpoint[] = ['append-fails', 'cut-fails']

function reached(point: Failpoint): boolean {
  if (process.env.APLAT_FAILPOINT !== point) return false
  if (!FAILING.includes(point)) process.kill(process.pid, 'SIGKILL')
  return true
}

/** The mode of every file aplat writes in a subject's folder: only its user reads it ("Where a subject lives"). */
export const PRIVATE = 0o600

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** What the owner answers a request: the entry, stored or found under its key, or the refusal. */
export type Answer =
  { ok: true; entry: Stored; replayed: boolean; warnings: Warning[] } | { ok: false; refused: Refused }

type Loaded = { ok: true; log: Stored[]; subject: Subject } | { ok: false; refused: Refused }

const edited = (detail: Json, hint: string): Loaded => ({ ok: false, refused: { error: 'edited', detail, hint } })

// The dotted paths where two JSON values differ, `items.` dropped so they read as the format's paths. The snapshot
// writes every field, `null` included ("The snapshot"), so a field missing on one side is a difference.
function differences(a: Json | undefined, b: Json | undefined, at = ''): string[] {
  if (isRecord(a) && isRecord(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((key) =>
      differences(a[key], b[key], at === '' ? key : `${at}.${key}`),
    )
  }
  const same = a !== undefined && b !== undefined && canonical(a) === canonical(b)
  return same ? [] : [at.replace(/^items\./, '')]
}

/**
 * Reads the log's complete lines and checks the snapshot against them ("On start", steps 3 and 4). A partial last
 * line is a write that was never answered, so it is ignored here and cut by the owner.
 */
export function load(dir: string): Loaded {
  // The snapshot first: it never runs ahead of the log, so a log read after it holds every entry it covers,
  // even while an owner commits.
  let snapshot: Json = null
  try {
    snapshot = JSON.parse(readFileSync(files(dir).snapshot, 'utf8'))
  } catch {
    // Missing or not JSON: rebuilt from the log.
  }
  const text = readFileSync(files(dir).log, 'utf8')
  const lines = text
    .slice(0, text.lastIndexOf('\n') + 1)
    .split('\n')
    .slice(0, -1)
  const log: Stored[] = []
  for (const [index, line] of lines.entries()) {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      parsed = undefined
    }
    const entry = tooDeep(parsed) === null ? Stored.safeParse(parsed) : null
    if (!entry?.success || entry.data.v !== index + 1) {
      return edited(
        { file: 'log.jsonl', line: index + 1 },
        `Line ${index + 1} of ${files(dir).log} is not entry ${index + 1}: the log was edited outside aplat. Restore it from a backup.`,
      )
    }
    log.push(entry.data)
  }
  if (snapshot !== null) {
    const version = isRecord(snapshot) ? snapshot.version : undefined
    const at = typeof version === 'number' && Number.isInteger(version) && version <= log.length ? version : -1
    const paths = at < 0 ? ['version'] : differences(replay(log.slice(0, at)), snapshot)
    if (paths.length > 0) {
      return edited(
        { file: 'subject.json', paths },
        `${files(dir).snapshot} was edited outside aplat. Change the subject with aplat apply; delete subject.json to rebuild it from the log.`,
      )
    }
  }
  return { ok: true, log, subject: replay(log) }
}

/** The v of the actor's latest entry up to `base`: what it had seen of its own work when it read version `base`. */
export function headOf(log: readonly Stored[], actor: Actor, base: number): number {
  return log.findLast((entry) => entry.actor === actor && entry.v <= base)?.v ?? 0
}

export const lastDone = (log: readonly Stored[]): number => log.findLast(closes)?.v ?? 0

/** An accepted answer as `aplat apply` prints it and `POST /ops` sends it. */
export function answered(answer: Extract<Answer, { ok: true }>) {
  return { ...answer.entry, ...(answer.replayed ? { replayed: true } : {}), warnings: answer.warnings }
}

/** The first invariant the log's subject breaks, as `invalid` would name it. */
export function invariantBroken(subject: Subject, slug: string): Refused | null {
  const breach = broken(subject)
  return breach ? refusedBy({ ok: false, error: 'invalid', detail: breach }, [], slug, subject.version) : null
}

/** The one process that writes a subject, holding flock(2) on its `lock` file until `close`. */
export class Owner {
  private readonly dir: string
  readonly slug: string
  private lock: number | null
  private readonly log: Stored[]
  private readonly byKey: Map<string, Stored>
  private current: Subject
  // Set when a failed append could not be cut back: the log may end in a torn line, so the owner writes nothing more.
  private stopped: string | null = null

  private constructor(dir: string, slug: string, lock: number, log: Stored[], subject: Subject) {
    this.dir = dir
    this.slug = slug
    this.lock = lock
    this.log = log
    this.byKey = new Map(log.map((entry) => [entry.key, entry]))
    this.current = subject
  }

  /** "On start": take the lock, cut a partial last line, check the snapshot, replay the log. */
  static start(dir: string, slug: string): { ok: true; owner: Owner } | { ok: false; refused: Refused } {
    const lock = tryLock(files(dir).lock)
    if (lock === null) {
      return {
        ok: false,
        refused: {
          error: 'locked',
          detail: { slug },
          hint: `Another aplat command holds ${slug}: run the command again in a moment.`,
        },
      }
    }
    // What a server left when it died: no server runs while this process holds the lock.
    rmSync(files(dir).server, { force: true })
    rmSync(files(dir).opener, { force: true })
    const log = readFileSync(files(dir).log)
    const cut = log.lastIndexOf(0x0a) + 1
    if (cut !== log.length) truncateSync(files(dir).log, cut)
    const loaded = load(dir)
    if (!loaded.ok) {
      unlock(lock)
      return loaded
    }
    return { ok: true, owner: new Owner(dir, slug, lock, loaded.log, loaded.subject) }
  }

  get subject(): Subject {
    return this.current
  }

  get entries(): readonly Stored[] {
    return this.log
  }

  /**
   * "Commit protocol", steps 1 to 6, for a request as it arrived: the one place a request is parsed, whoever sent
   * it. Step 7 is `save`, which may lag. Once `close` ran, it refuses every request and writes nothing.
   */
  handle(actor: Actor, body: unknown): Answer {
    if (this.lock === null) {
      const hint = `The owner of ${this.slug} stopped: send the request again; the next owner takes it.`
      return { ok: false, refused: { error: 'no-owner', detail: { slug: this.slug }, hint } }
    }
    const started = performance.now()
    const deep = tooDeep(body)
    const parsed = deep === null ? RequestBody.safeParse(body) : null
    const version = this.current.version
    const issues = parsed === null ? [deepIssue(deep ?? '')] : parsed.success ? [] : issuesOf(parsed.error)
    const answer: Answer = parsed?.success
      ? this.commit(actor, parsed.data)
      : { ok: false, refused: malformed({ reason: 'malformed', issues }, this.slug, version) }
    const request = parsed?.success
      ? { key: parsed.data.key, base: parsed.data.base, ops: parsed.data.ops.map((op) => op.type) }
      : {}
    const line = {
      at: new Date().toISOString(),
      actor,
      ...request,
      ...(answer.ok ? { v: answer.entry.v, replayed: answer.replayed } : { error: answer.refused.error }),
      ms: Math.round(performance.now() - started),
    }
    this.record(line)
    return answer
  }

  // A line of requests.jsonl, which is written, never read: a line it loses must not fail a request already committed.
  private record(line: object): void {
    try {
      appendFileSync(files(this.dir).requests, `${JSON.stringify(line)}\n`, { mode: PRIVATE })
    } catch (error) {
      process.stderr.write(`aplat: ${files(this.dir).requests} was not written: ${messageOf(error)}\n`)
    }
  }

  private commit(actor: Actor, { key, base, head, ops }: RequestBody): Answer {
    const version = this.current.version
    if (this.stopped) return { ok: false, refused: this.failed(this.stopped) }
    if (head > version)
      return { ok: false, refused: malformed({ reason: 'head-ahead', head, version }, this.slug, version) }
    const hash = `sha256:${sha256(canonical({ base, head, ops }))}`
    const stored = this.byKey.get(key)
    if (stored) {
      if (stored.actor === actor && stored.hash === hash) {
        return { ok: true, entry: stored, replayed: true, warnings: warnings(this.current) }
      }
      const what = stored.actor === actor ? 'with other operations' : 'for another actor'
      return {
        ok: false,
        refused: {
          error: 'key-reused',
          detail: { key, v: stored.v },
          hint: `Key ${key} already committed entry ${stored.v} ${what}: send this change under a new key, or without --key.`,
        },
      }
    }
    const judged = evaluate(this.current, this.log, actor, { base, ops })
    if (!judged.ok) return { ok: false, refused: refusedBy(judged, ops, this.slug, version) }
    const entry: Stored = {
      formatVersion: FORMAT_VERSION,
      v: version + 1,
      at: new Date().toISOString(),
      actor,
      key,
      hash,
      base,
      ops,
      patch: judged.patch,
      kept: judged.kept,
    }
    const failure = this.append(entry)
    if (failure) return { ok: false, refused: this.failed(failure) }
    this.log.push(entry)
    this.byKey.set(key, entry)
    this.current = replay([entry], this.current)
    return { ok: true, entry, replayed: false, warnings: judged.warnings }
  }

  private failed(message: string): Refused {
    const log = files(this.dir).log
    const hint = this.stopped
      ? `Writing ${log} failed and cutting it back failed too (${message}): this owner writes nothing more. Fix the disk, restart the owner, then send the same request again.`
      : `Writing ${log} failed (${message}): free disk space or fix its permissions, then send the same request again.`
    return { error: 'io', detail: { message }, hint }
  }

  // Step 5: append and flush; on failure, cut the file back to its length before the write. If the cut fails too,
  // the next entry would be glued to a torn line: the owner stops writing, and the next start cuts the line.
  private append(entry: Stored): string | null {
    const line = Buffer.from(`${JSON.stringify(entry)}\n`)
    const fd = openSync(files(this.dir).log, 'a')
    const size = fstatSync(fd).size
    try {
      const failing = ['append-torn', ...FAILING].includes(process.env.APLAT_FAILPOINT ?? '')
      const end = failing ? line.length >> 1 : line.length
      let written = 0
      while (written < end) written += writeSync(fd, line, written, end - written)
      reached('append-torn')
      if (FAILING.some(reached)) throw new Error('the append failed after a partial write')
      fsyncSync(fd)
      reached('after-append')
      return null
    } catch (error) {
      try {
        if (reached('cut-fails')) throw new Error('the cut-back failed', { cause: error })
        ftruncateSync(fd, size)
        fsyncSync(fd)
        return messageOf(error)
      } catch (cut) {
        this.stopped = `${messageOf(error)}; ${messageOf(cut)}`
        return this.stopped
      }
    } finally {
      closeSync(fd)
    }
  }

  /**
   * Step 7: the snapshot, through a temporary file renamed over the old one. It may lag and never decides anything:
   * a failure fails no request, so it is said on stderr and in requests.jsonl and returned, and the next save
   * catches the snapshot up.
   */
  save(): string | null {
    reached('before-snapshot')
    const temporary = `${files(this.dir).snapshot}.${process.pid}.tmp`
    try {
      const fd = openSync(temporary, 'w', PRIVATE)
      try {
        writeSync(fd, `${JSON.stringify(this.current, null, 2)}\n`)
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      reached('mid-snapshot')
      renameSync(temporary, files(this.dir).snapshot)
      return null
    } catch (error) {
      rmSync(temporary, { force: true })
      const failure = `${files(this.dir).snapshot} was not written (${messageOf(error)}); the log holds every entry, and the next save writes it`
      process.stderr.write(`aplat: ${failure}\n`)
      this.record({ at: new Date().toISOString(), snapshot: failure })
      return failure
    }
  }

  /**
   * Writes the snapshot, removes what told others a server runs, then releases the lock, whatever the save did: once
   * the lock is free, server.json may be the next owner's.
   */
  close(): string | null {
    if (this.lock === null) return null
    const failure = this.save()
    rmSync(files(this.dir).server, { force: true })
    rmSync(files(this.dir).opener, { force: true })
    unlock(this.lock)
    this.lock = null
    return failure
  }
}

export const exists = (dir: string) => existsSync(files(dir).log)
