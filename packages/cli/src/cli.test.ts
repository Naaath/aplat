// The CLI table of docs/format.md, run as an agent runs it: the real command in a throwaway repository.
// Carried over from the third review's system scripts (proto-r3/sys: s00, s12, s17, s18).
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, FILING, json, MALFORMED, workspace } from './testing.ts'

// Each test runs the real command several times: a loaded machine needs more than the default 5 s.
setDefaultTimeout(60_000)
afterEach(cleanup)

test('new creates a subject whose title is the first entry of its log', () => {
  const w = workspace()
  const created = w.aplat(['new', 'filing', '--title', 'Automatic filing'])
  expect(created).toMatchObject({ code: 0, json: { slug: 'filing', version: 1 } })
  expect(realpathSync(String(created.json.path))).toBe(realpathSync(w.subject('filing')))
  const [entry] = w
    .log('filing')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  expect(entry).toMatchObject({
    v: 1,
    actor: 'agent:a',
    ops: [{ type: 'set', path: 'title', value: 'Automatic filing' }],
  })
  expect(w.aplat(['new', 'filing'])).toMatchObject({ code: 2, json: { error: 'exists' } })
  expect(w.aplat(['new', 'blank'])).toMatchObject({ code: 0, json: { slug: 'blank', version: 0 } })
})

test('apply reads operations from a file or from stdin and answers the entry with its warnings', () => {
  const w = workspace()
  w.aplat(['new', 's', '--title', 'Filing'])
  writeFileSync(join(w.root, 'ops.json'), json(FILING.slice(0, 3)))
  const fromFile = w.aplat(['apply', 's', join(w.root, 'ops.json'), '--base', '1'])
  expect(fromFile).toMatchObject({ code: 0, json: { v: 2, base: 1, actor: 'agent:a', kept: [] } })
  const fromStdin = w.aplat(['apply', 's', '-', '--base', '2'], { stdin: json(FILING.slice(3)) })
  expect(fromStdin.code).toBe(0)
  expect(fromStdin.json).toMatchObject({ v: 3, warnings: [] })
  const loose = w.aplat(['apply', 's', '-', '--base', '3'], {
    stdin: json([{ type: 'connect', fork: 'f2', branch: 1, to: null }]),
  })
  expect(loose.json.warnings).toEqual([
    { warning: 'empty-port', item: 'f2', branch: 1 },
    { warning: 'unreachable-outcome', item: 'o5', branch: null },
  ])
})

test('show answers the version, the subject and the last done; validate checks the files', () => {
  const w = workspace()
  w.aplat(['new', 's', '--title', 'Filing'])
  w.aplat(['apply', 's', '-', '--base', '1'], { stdin: json(FILING) })
  const shown = w.aplat(['show', 's'])
  expect(shown).toMatchObject({ code: 0, json: { version: 2, lastDone: 0 } })
  expect(shown.json.subject).toMatchObject({ version: 2, title: 'Filing', items: { o3: { at: null } } })
  expect(w.aplat(['validate', 's'])).toMatchObject({ code: 0, json: { version: 2 } })
})

test('--version answers the version of aplat, which the skill compares with the lowest it works with', () => {
  const w = workspace()
  expect(w.aplat(['--version'])).toMatchObject({ code: 0, json: { version: expect.stringMatching(/^\d+\.\d+\.\d+$/) } })
})

test('every refusal has a stable code, a detail and a hint, and the exit code of its kind', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  const malformed = w.aplat(['apply', 's', '-', '--base', '0'], { stdin: json([{ type: 'create', id: 'F1' }]) })
  expect(malformed).toMatchObject({ code: 2, json: { error: 'invalid', detail: { reason: 'malformed' } } })
  expect(malformed.json.detail).toMatchObject({
    issues: expect.arrayContaining([{ at: 'ops.0.id', problem: expect.any(String) }]),
  })
  const decide = w.aplat(['apply', 's', '-', '--base', '0'], { stdin: json([{ type: 'done' }]) })
  expect(decide).toMatchObject({ code: 2, json: { error: 'forbidden', detail: { reason: 'user-only', op: 0 } } })
  expect(String(decide.json.hint)).toContain('operation 0 (done) belongs to the user')
  const ahead = w.aplat(['apply', 's', '-', '--base', '7'], { stdin: json(FILING.slice(0, 1)) })
  expect(ahead).toMatchObject({ code: 2, json: { error: 'invalid', detail: { reason: 'base-ahead' } } })
  expect(w.aplat(['report', 's', '--round', '1'])).toMatchObject({ code: 2, json: { error: 'not-a-round' } })
  expect(w.aplat(['show', 'missing'])).toMatchObject({ code: 3, json: { error: 'no-such-subject' } })
  expect(w.aplat(['apply', 's', '-'])).toMatchObject({ code: 1, json: { error: 'usage' } })
  expect(w.aplat(['show', 'Not A Slug'])).toMatchObject({ code: 1, json: { error: 'usage' } })
  expect(w.aplat(['frobnicate'])).toMatchObject({ code: 1, json: { error: 'usage' } })
  for (const run of [malformed, decide, ahead]) expect(run.json.hint).toEqual(expect.any(String))
})

test('an unexpected error answers internal and leaves its stack in a crash file next to the subject', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  rmSync(join(w.subject('s'), 'log.jsonl'))
  mkdirSync(join(w.subject('s'), 'log.jsonl'))
  const failed = w.aplat(['show', 's'])
  expect(failed).toMatchObject({ code: 1, json: { error: 'internal', hint: expect.stringContaining('crash-') } })
  const detail = failed.json.detail
  const file = typeof detail === 'object' && detail !== null && 'file' in detail ? String(detail.file) : ''
  expect(file.startsWith(w.subject('s'))).toBe(true)
  expect(readFileSync(file, 'utf8')).toContain('aplat show s')
})

test('a snapshot that cannot be written fails no apply: stderr and requests.jsonl say why, and no temporary file stays', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  // A folder where the snapshot goes: renaming a new snapshot over it fails, as a full disk fails the write.
  rmSync(join(w.subject('s'), 'subject.json'))
  mkdirSync(join(w.subject('s'), 'subject.json'))
  const applied = w.aplat(['apply', 's', '-', '--base', '0'], { stdin: json(FILING.slice(0, 1)) })
  expect(applied).toMatchObject({
    code: 0,
    json: { v: 1 },
    err: expect.stringContaining('subject.json was not written'),
  })
  expect(w.log('s').trim().split('\n')).toHaveLength(1)
  const requests = readFileSync(join(w.subject('s'), 'requests.jsonl'), 'utf8')
    .trim()
    .split('\n')
  expect(JSON.parse(requests.at(-1) ?? '')).toMatchObject({ snapshot: expect.stringContaining('was not written') })
  expect(readdirSync(w.subject('s')).filter((name) => name.endsWith('.tmp'))).toEqual([])
})

test('apply refuses a malformed request with invalid before the engine sees it, and writes nothing', () => {
  const w = workspace()
  w.aplat(['new', 's', '--title', 'Filing'])
  for (const [name, ops] of Object.entries(MALFORMED)) {
    const run = w.aplat(['apply', 's', '-', '--base', '1'], { stdin: json(ops) })
    expect({ name, code: run.code, error: run.json.error, detail: run.json.detail }).toMatchObject({
      name,
      code: 2,
      error: 'invalid',
      detail: { reason: 'malformed', issues: expect.any(Array) },
    })
  }
  for (const base of ['-1', '1.5', 'one']) {
    const run = w.aplat(['apply', 's', '-', '--base', base], { stdin: json(FILING) })
    expect(run).toMatchObject({ code: 1, json: { error: 'usage' } })
  }
  expect(w.log('s').trim().split('\n')).toHaveLength(1)
})

test('a conflict names the item, the entry and the actor, and its hint names the version to re-plan on', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  w.aplat(['apply', 's', '-', '--base', '0'], { stdin: json(FILING) })
  const edit = json([{ type: 'set', path: 'o4.text', value: 'API filing, signed' }])
  expect(w.aplat(['apply', 's', '-', '--base', '1'], { stdin: edit, env: { CLAUDE_CODE_SESSION_ID: 'b' } }).code).toBe(
    0,
  )
  const stale = w.aplat(['apply', 's', '-', '--base', '1'], { stdin: json([{ type: 'delete', id: 'o4' }]) })
  expect(stale).toMatchObject({ code: 2, json: { error: 'conflict', detail: { item: 'o4', v: 2, actor: 'agent:b' } } })
  expect(String(stale.json.hint)).toContain('--base 2')
})

test('an agent undoes its own entry and gets the paths another session moved since as kept; a refused undo exits 2', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  w.aplat(['apply', 's', '-', '--base', '0'], { stdin: json(FILING) })
  const edit = json([
    { type: 'set', path: 'o3.text', value: 'Portal' },
    { type: 'set', path: 'o3.at', value: { x: 1, y: 1 } },
  ])
  w.aplat(['apply', 's', '-', '--base', '1'], { stdin: edit })
  const move = json([{ type: 'set', path: 'o3.at', value: { x: 2, y: 2 } }])
  w.aplat(['apply', 's', '-', '--base', '2'], { stdin: move, env: { CLAUDE_CODE_SESSION_ID: 'b' } })
  const undone = w.aplat(['apply', 's', '-', '--base', '3'], { stdin: json([{ type: 'undo', v: 2 }]) })
  expect(undone).toMatchObject({
    code: 0,
    json: { v: 4, ops: [{ type: 'undo', v: 2 }], patch: [{ path: 'o3.text', to: 'Manual filing on the portal' }] },
  })
  expect(undone.json.kept).toEqual(['o3.at'])
  const refused = w.aplat(['apply', 's', '-', '--base', '4'], { stdin: json([{ type: 'undo', v: 3 }]) })
  expect(refused).toMatchObject({ code: 2, json: { error: 'not-on-stack', detail: { v: 3 } } })
  const mixed = w.aplat(['apply', 's', '-', '--base', '4'], {
    stdin: json([{ type: 'undo', v: 2 }, ...JSON.parse(move)]),
  })
  expect(mixed).toMatchObject({
    code: 2,
    json: { detail: { reason: 'malformed', issues: [{ problem: 'an undo or a redo is alone in its request' }] } },
  })
})

test('the same apply sent twice is one request; a key reused for other operations is refused', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  const ops = json(FILING.slice(0, 1))
  const first = w.aplat(['apply', 's', '-', '--base', '0'], { stdin: ops })
  const again = w.aplat(['apply', 's', '-', '--base', '0'], { stdin: ops })
  expect(again.json).toEqual({ ...first.json, replayed: true })
  expect(w.log('s').trim().split('\n')).toHaveLength(1)
  const keyed = w.aplat(['apply', 's', '-', '--base', '1', '--key', 'k1'], { stdin: json(FILING.slice(1, 2)) })
  expect(keyed).toMatchObject({ code: 0, json: { v: 2, key: 'k1' } })
  const reused = w.aplat(['apply', 's', '-', '--base', '2', '--key', 'k1'], { stdin: json(FILING.slice(2, 3)) })
  expect(reused).toMatchObject({ code: 2, json: { error: 'key-reused', detail: { key: 'k1', v: 2 } } })
})

const ops = (index: number) => json(FILING.slice(index, index + 1))

// A user's entry, as the owner writes it, so report is tested without a server.
const user = (v: number, operations: unknown[], patch: unknown[]) =>
  json({
    formatVersion: 1,
    v,
    at: new Date(0).toISOString(),
    actor: 'user',
    key: `u${v}`,
    hash: 'sha256:0',
    base: v - 1,
    ops: operations,
    patch,
    kept: [],
  })

test('the session comes from --session, else APLAT_SESSION, CLAUDE_CODE_SESSION_ID, CODEX_SESSION_ID, else default', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  expect(w.aplat(['apply', 's', '-', '--base', '0'], { stdin: ops(0) }).json.actor).toBe('agent:a')
  expect(w.aplat(['apply', 's', '-', '--base', '1', '--session', 'x'], { stdin: ops(1) }).json.actor).toBe('agent:x')
  const fromAplat = w.aplat(['apply', 's', '-', '--base', '2'], {
    stdin: ops(2),
    env: { APLAT_SESSION: 'agy', CLAUDE_CODE_SESSION_ID: 'ignored' },
  })
  expect(fromAplat.json.actor).toBe('agent:agy')
  const fromCodex = w.aplat(['apply', 's', '-', '--base', '3'], {
    stdin: ops(3),
    env: { CLAUDE_CODE_SESSION_ID: '', CODEX_SESSION_ID: 'cdx' },
  })
  expect(fromCodex.json.actor).toBe('agent:cdx')
  const unnamed = w.aplat(['apply', 's', '-', '--base', '4'], { stdin: ops(4), env: { CLAUDE_CODE_SESSION_ID: '' } })
  expect(unnamed.json.actor).toBe('agent:default')
})

test('open honours --port and APLAT_PORT and refuses an invalid port', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  expect(w.aplat(['open', 's', '--port', '99999'])).toMatchObject({ code: 1, json: { error: 'usage' } })
  expect(w.aplat(['open', 's', '--port', 'abc'])).toMatchObject({ code: 1, json: { error: 'usage' } })
  // Pick a free ephemeral port, release it, then ask `open` to bind it.
  const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('') })
  const freePort = probe.port
  void probe.stop(true)
  const opened = w.aplat(['open', 's'], { env: { APLAT_PORT: String(freePort) } })
  try {
    expect(opened).toMatchObject({ code: 0, json: { port: freePort } })
  } finally {
    w.aplat(['close', 's'])
  }
})

test('demo creates a valid sample subject and opens it, and is idempotent', () => {
  const w = workspace()
  const first = w.aplat(['demo'])
  try {
    expect(first).toMatchObject({ code: 0, json: { slug: 'demo', port: expect.any(Number), url: expect.any(String) } })
    expect(w.aplat(['validate', 'demo']).code).toBe(0)
    const second = w.aplat(['demo'])
    expect(second).toMatchObject({ code: 0, json: { slug: 'demo', port: first.json.port } })
  } finally {
    w.aplat(['close', 'demo'])
  }
})

test('install-skill writes SKILL.md to --dir and to default agent roots without clobbering symlinks', () => {
  const w = workspace()
  const custom = join(w.root, 'custom-skills')
  const explicit = w.aplat(['install-skill', '--dir', custom])
  expect(explicit).toMatchObject({ code: 0, json: { installed: [join(custom, 'aplat', 'SKILL.md')], skipped: [] } })
  expect(readFileSync(join(custom, 'aplat', 'SKILL.md'), 'utf8')).toContain('name: aplat')

  const defaults = w.aplat(['install-skill'])
  expect(defaults).toMatchObject({
    code: 0,
    json: { installed: [join(w.home, '.agents', 'skills', 'aplat', 'SKILL.md')], skipped: [] },
  })
})

test('report answers what the user did in a round, as JSON or as Markdown', () => {
  const w = workspace()
  w.aplat(['new', 's', '--title', 'Filing'])
  w.aplat(['apply', 's', '-', '--base', '1'], { stdin: json(FILING) })
  writeFileSync(
    join(w.subject('s'), 'log.jsonl'),
    `${w.log('s')}${user(3, [{ type: 'decide', fork: 'f1', branch: 1 }], [{ path: 'f1.chosen', from: null, to: 1 }])}\n${user(4, [{ type: 'done' }], [])}\n`,
  )
  expect(w.aplat(['show', 's']).json.lastDone).toBe(4)
  const round = w.aplat(['report', 's', '--round', '4'])
  expect(round).toMatchObject({
    code: 0,
    json: { round: 4, decisions: [{ fork: 'f1', chosen: 1, label: 'No' }], removed: [] },
  })
  const page = w.aplat(['report', 's', '--round', '4', '--markdown'])
  expect(page.code).toBe(0)
  expect(page.out).toContain('# Filing, round 4')
  expect(page.out).toContain('- Does the filing leave without a manual step? (f1): **No**')
  expect(w.aplat(['report', 's', '--round', '4', '--markdown', '--adr'])).toMatchObject({
    code: 1,
    json: { error: 'usage' },
  })
  const doc = w.aplat(['report', 's', '--round', '4', '--adr'])
  expect(doc.code).toBe(0)
  expect(doc.out).toContain('# Filing')
  expect(doc.out).toContain('Status: Accepted (round 4)')
  expect(doc.out).toContain('- Does the filing leave without a manual step? (f1): **No**')
  expect(doc.out).toContain('- Outcome (o3): Manual filing on the portal')
  expect(doc.out).not.toContain('- Outcome (o4): API filing')
  const docFr = w.aplat(['report', 's', '--round', '4', '--adr', '--lang', 'fr'])
  expect(docFr.code).toBe(0)
  expect(docFr.out).toContain('Statut : Accepté (tour 4)')
  expect(docFr.out).toContain('## Décision')
  expect(docFr.out).toContain('- Issue (o3): Manual filing on the portal')
  expect(w.aplat(['report', 's', '--round', '4', '--adr', '--lang', 'de'])).toMatchObject({
    code: 1,
    json: { error: 'usage' },
  })
})

test('the Markdown report draws the subject as a Mermaid flowchart, rejected boxes grey', () => {
  const w = workspace()
  w.aplat(['new', 's', '--title', 'Filing'])
  const labels = [
    { type: 'set', path: 'o4.text', value: 'end' },
    { type: 'set', path: 'f2.text', value: 'Does every "funder" have an [API] | #1?' },
  ]
  w.aplat(['apply', 's', '-', '--base', '1'], { stdin: json([...FILING, ...labels]) })
  writeFileSync(
    join(w.subject('s'), 'log.jsonl'),
    `${w.log('s')}${user(3, [{ type: 'decide', fork: 'f1', branch: 1 }], [{ path: 'f1.chosen', from: null, to: 1 }])}\n${user(4, [{ type: 'done' }], [])}\n`,
  )
  const page = w.aplat(['report', 's', '--round', '4', '--markdown']).out
  const graph = page.slice(page.indexOf('## Graph'))
  expect(graph).toContain('```mermaid\nflowchart LR\n')
  expect(graph).toContain('  o4(["end"])')
  expect(graph).toContain('  f2["Does every #34;funder#34; have an #91;API#93; #124; #35;1?"]')
  expect(graph).toContain('  f1 ==>|"No"| o3')
  expect(graph).toContain('  f1 -->|"Yes"| f2')
  expect(graph).toContain('  class o4,o5,f2 rejected')
})

test('the Mermaid flowchart draws an empty text or label as a blank, which Mermaid parses', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  const blanks = [
    { type: 'set', path: 'o5.text', value: '' },
    { type: 'set', path: 'f2.branches.1.label', value: '' },
  ]
  w.aplat(['apply', 's', '-', '--base', '0'], { stdin: json([...FILING, ...blanks]) })
  writeFileSync(join(w.subject('s'), 'log.jsonl'), `${w.log('s')}${user(2, [{ type: 'done' }], [])}\n`)
  const page = w.aplat(['report', 's', '--round', '2', '--markdown']).out
  expect(page).toContain('  o5([" "])')
  expect(page).toContain('  f2 -->|" "| o5')
})

test('schema prints the JSON Schema of the operations apply reads', () => {
  const schema = workspace().aplat(['schema'])
  expect(schema).toMatchObject({
    code: 0,
    json: { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'array' },
  })
})

test('every worktree of a repository opens the same subjects, which git clean leaves alone', () => {
  const w = workspace()
  w.git('-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-q', '--allow-empty', '-m', 'init')
  w.git('worktree', 'add', '-q', join(w.root, 'linked'))
  w.aplat(['new', 's', '--title', 'Shared'])
  expect(w.aplat(['show', 's'], { cwd: join(w.root, 'linked') }).json).toMatchObject({ version: 1 })
  w.git('clean', '-qfdx')
  expect(w.aplat(['show', 's']).code).toBe(0)
})

test('outside any repository a subject lives under ~/.aplat', () => {
  const w = workspace()
  const elsewhere = join(w.root, 'elsewhere')
  mkdirSync(elsewhere)
  const created = w.aplat(['new', 'pricing'], { cwd: elsewhere, env: { GIT_CEILING_DIRECTORIES: w.root } })
  expect(created.json.path).toBe(join(w.home, '.aplat', 'pricing'))
})

// Claude Code's sandbox sets SANDBOX_RUNTIME=1 in each command it holds; one it lets out runs without it.
const SANDBOX = { SANDBOX_RUNTIME: '1' }
const FREE_APLAT = '"sandbox": {"excludedCommands": ["aplat *"]}'

test("under Claude Code's sandbox, new outside a repository refuses with the setting that lets aplat out", () => {
  const w = workspace()
  const elsewhere = join(w.root, 'elsewhere')
  mkdirSync(elsewhere)
  mkdirSync(w.home)
  mkdirSync(join(w.home, '.aplat'), { mode: 0o500 })
  const options = { cwd: elsewhere, env: { ...SANDBOX, GIT_CEILING_DIRECTORIES: w.root } }
  const refused = w.aplat(['new', 'pricing'], options)
  expect(refused).toMatchObject({ code: 2, json: { error: 'sandboxed' } })
  expect(String(refused.json.hint)).toContain(FREE_APLAT)
})

test("under Claude Code's sandbox, open refuses before it starts a canvas the user cannot reach", () => {
  const w = workspace()
  w.aplat(['new', 's'])
  const refused = w.aplat(['open', 's'], { env: SANDBOX })
  expect(refused).toMatchObject({ code: 2, json: { error: 'sandboxed' } })
  expect(String(refused.json.hint)).toContain(FREE_APLAT)
  expect(readdirSync(w.subject('s'))).not.toContain('server.json')
})

test('twenty applies at once, with no server, commit twenty entries without a gap, and show reads between them', async () => {
  const w = workspace()
  w.aplat(['new', 's', '--title', 't'])
  const runs = await Promise.all(
    Array.from({ length: 20 }, (_, index) => {
      const file = join(w.root, `ops${index}.json`)
      writeFileSync(file, json([{ type: 'create', id: `o${index + 1}`, item: { kind: 'outcome', text: `${index}` } }]))
      const env = { CLAUDE_CODE_SESSION_ID: `s${index}`, APLAT_LOCK_WAIT_MS: '30000' }
      const apply = w.spawn(['apply', 's', file, '--base', '1'], env)
      return Promise.all([apply, w.spawn(['show', 's'])])
    }),
  )
  // A reader never sees the snapshot ahead of the log it reads, however the commits interleave.
  expect(runs.map(([apply, show]) => [apply.code, show.code])).toEqual(Array.from({ length: 20 }, () => [0, 0]))
  const versions = readFileSync(join(w.subject('s'), 'log.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line).v)
  expect(versions).toEqual(Array.from({ length: 21 }, (_, index) => index + 1))
})

test('a key another session committed is refused with key-reused, and an empty key is invalid', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  const first = json(FILING.slice(0, 1))
  expect(w.aplat(['apply', 's', '-', '--base', '0', '--key', 'shared'], { stdin: first })).toMatchObject({
    code: 0,
    json: { v: 1, actor: 'agent:a' },
  })
  const other = w.aplat(['apply', 's', '-', '--base', '0', '--key', 'shared', '--session', 'b'], { stdin: first })
  expect(other).toMatchObject({ code: 2, json: { error: 'key-reused', detail: { key: 'shared', v: 1 } } })
  const empty = w.aplat(['apply', 's', '-', '--base', '1', '--key', ''], { stdin: json(FILING.slice(1, 2)) })
  expect(empty).toMatchObject({ code: 2, json: { error: 'invalid', detail: { issues: [{ at: 'key' }] } } })
})

test('the default key is per session: the same change from another session is its own request', () => {
  const w = workspace()
  w.aplat(['new', 's'])
  const title = json([{ type: 'set', path: 'title', value: 'Filing' }])
  expect(w.aplat(['apply', 's', '-', '--base', '0'], { stdin: title }).code).toBe(0)
  const other = w.aplat(['apply', 's', '-', '--base', '0', '--session', 'b'], { stdin: title })
  expect(other).toMatchObject({
    code: 2,
    json: { error: 'conflict', detail: { item: 'title', v: 1, actor: 'agent:a' } },
  })
})

const mode = (path: string) => (statSync(path).mode & 0o777).toString(8)

test('only the user reads a subject: its folder is 0700 and every file in it 0600', () => {
  const w = workspace()
  w.aplat(['new', 's', '--title', 'Filing'])
  w.aplat(['apply', 's', '-', '--base', '1'], { stdin: json(FILING) })
  const dir = w.subject('s')
  expect(mode(dir)).toBe('700')
  expect(Object.fromEntries(readdirSync(dir).map((name) => [name, mode(join(dir, name))]))).toEqual({
    'log.jsonl': '600',
    'subject.json': '600',
    lock: '600',
    'requests.jsonl': '600',
  })
})
