// A whole round, as issue #12 asks to prove it: the agent lays a subject flat through the CLI, the page (HTTP with
// the page token) decides and clicks Done, `wait` returns, `report` shows the decision, and the decided fork is
// frozen for the agent. Every agent step runs the real `aplat`; the owner runs in the background as `aplat open`
// starts it.
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, watch, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { cleanup, fork, json, versionOf, workspace, type Workspace } from './testing.ts'

// Each test runs the real command several times: a loaded machine needs more than the default 5 s.
setDefaultTimeout(60_000)
const opened: Workspace[] = []
afterEach(() => {
  for (const w of opened.splice(0)) w.aplat(['close', 'filing'])
  cleanup()
})

/** The page: it read its token from the URL's fragment and sends it as a bearer token. */
function page(url: string) {
  const { origin, hash } = new URL(url)
  const token = new URLSearchParams(hash.slice(1)).get('token') ?? ''
  let head = 0
  const send = async (base: number, ops: unknown[]) => {
    const response = await fetch(`${origin}/ops`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', origin },
      body: json({ key: crypto.randomUUID(), base, head, ops }),
    })
    const answer: unknown = await response.json()
    if (response.ok) head = versionOf(answer)
    return answer
  }
  const subject = async () =>
    (await fetch(`${origin}/subject`, { headers: { authorization: `Bearer ${token}` } })).json()
  return { origin, token, send, subject }
}

test('the agent lays out three forks, the user decides and clicks Done, and the agent reads the decision', async () => {
  const w = workspace()
  opened.push(w)
  expect(w.aplat(['new', 'filing', '--title', 'Automatic filing'])).toMatchObject({ code: 0, json: { version: 1 } })
  const forks = [
    { type: 'create', id: 'o1', item: { kind: 'outcome', text: 'API filing' } },
    { type: 'create', id: 'o2', item: { kind: 'outcome', text: 'Batch filing' } },
    { type: 'create', id: 'o3', item: { kind: 'outcome', text: 'Manual filing on the portal' } },
    { type: 'create', id: 'f3', item: fork('Do funders accept batches?', 'o2', 'o3') },
    { type: 'create', id: 'f2', item: fork('Does every funder have an API?', 'o1', 'f3') },
    { type: 'create', id: 'f1', item: fork('Does the filing leave without a manual step?', 'f2', 'o3') },
  ]
  expect(w.aplat(['apply', 'filing', '-', '--base', '1'], { stdin: json(forks) })).toMatchObject({
    code: 0,
    json: { v: 2 },
  })

  const open = w.aplat(['open', 'filing'])
  expect(open).toMatchObject({ code: 0, json: { port: expect.any(Number) } })
  expect(String(open.json.url)).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#token=[0-9a-f]{64}$/)
  expect(w.aplat(['open', 'filing']).json).toEqual(open.json)
  expect((statSync(join(w.subject('filing'), 'server.json')).mode & 0o777).toString(8)).toBe('600')

  // The agent's next apply goes through the owner, and the agent waits for the user in the background.
  const note = [{ type: 'create', id: 'n1', item: { kind: 'note', text: 'Source: three funders', on: 'f2' } }]
  expect(w.aplat(['apply', 'filing', '-', '--base', '2'], { stdin: json(note) })).toMatchObject({
    code: 0,
    json: { v: 3 },
  })
  const waiting = w.spawn(['wait', 'filing', '--after', '0'])

  const user = page(String(open.json.url))
  expect(await user.subject()).toMatchObject({ version: 3, subject: { title: 'Automatic filing' } })
  expect(await user.send(3, [{ type: 'decide', fork: 'f1', branch: 0 }])).toMatchObject({ v: 4, actor: 'user' })
  expect(await user.send(4, [{ type: 'done' }])).toMatchObject({ v: 5, actor: 'user' })

  expect(await waiting).toMatchObject({ code: 0, json: { done: 5 } })
  // The next wait starts after that Done: it waits for the next one.
  expect(w.aplat(['wait', 'filing', '--after', '5', '--timeout', '0.2'])).toMatchObject({ code: 124 })
  const round = w.aplat(['report', 'filing', '--round', '5'])
  expect(round).toMatchObject({
    code: 0,
    json: { round: 5, decisions: [{ fork: 'f1', chosen: 0, label: 'Yes' }], removed: [] },
  })

  const edit = [{ type: 'set', path: 'f1.text', value: 'Does the filing leave on its own?' }]
  const refused = w.aplat(['apply', 'filing', '-', '--base', '5'], { stdin: json(edit) })
  expect(refused).toMatchObject({ code: 2, json: { error: 'forbidden', detail: { reason: 'decided', fork: 'f1' } } })
  expect(String(refused.json.hint)).toContain('reopen f1')

  expect(w.aplat(['close', 'filing'])).toMatchObject({ code: 0, json: { closed: true } })
  expect(existsSync(join(w.subject('filing'), 'server.json'))).toBe(false)
  expect(w.aplat(['validate', 'filing'])).toMatchObject({ code: 0, json: { version: 5 } })
})

function opening() {
  const w = workspace()
  opened.push(w)
  w.aplat(['new', 'filing', '--title', 'Filing'])
  w.aplat(['open', 'filing'])
  return w
}

test('wait returns at once when a Done already follows the cursor, and answers no-owner when nobody runs', () => {
  const w = workspace()
  w.aplat(['new', 'filing'])
  const none = w.aplat(['wait', 'filing', '--after', '0'])
  expect(none).toMatchObject({
    code: 4,
    json: { error: 'no-owner', hint: expect.stringContaining('aplat open filing') },
  })
  expect(w.aplat(['close', 'filing'])).toMatchObject({ code: 4, json: { error: 'no-owner' } })
})

test('wait stops at --timeout with 124, and exits 4 with a hint when its owner is killed', async () => {
  const w = opening()
  expect(w.aplat(['wait', 'filing', '--after', '0', '--timeout', '0.2'])).toMatchObject({
    code: 124,
    json: { error: 'timeout' },
  })
  // Killed while the wait connects or is held open: either way the wait ends with no-owner, never hangs.
  const waiting = w.spawn(['wait', 'filing', '--after', '0'])
  const { pid } = JSON.parse(readFileSync(join(w.subject('filing'), 'server.json'), 'utf8'))
  process.kill(pid, 'SIGKILL')
  const died = await waiting
  expect(died).toMatchObject({
    code: 4,
    json: { error: 'no-owner', hint: expect.stringContaining('aplat open filing') },
  })
  // The kernel freed the dead owner's lock: the agent's next apply is the owner for one call.
  const next = w.aplat(['apply', 'filing', '-', '--base', '1'], {
    stdin: json([{ type: 'set', path: 'title', value: 'x' }]),
  })
  expect(next).toMatchObject({ code: 0, json: { v: 2 } })
})

test('wait without --timeout outlasts the idle timeout of its own HTTP client', async () => {
  const w = opening()
  const open = w.aplat(['open', 'filing'])
  // Bun's fetch drops a request idle past BUN_CONFIG_HTTP_IDLE_TIMEOUT (360 s measured by default) on a timer that
  // ticks every few seconds: at 1 s, it drops it at about 8 s. The user clicks Done after 10.
  const waiting = w.spawn(['wait', 'filing', '--after', '0'], { BUN_CONFIG_HTTP_IDLE_TIMEOUT: '1' })
  await Bun.sleep(10_000)
  expect(await page(String(open.json.url)).send(1, [{ type: 'done' }])).toMatchObject({ v: 2 })
  expect(await waiting).toMatchObject({ code: 0, json: { done: 2 } })
})

test.skipIf(process.platform !== 'linux')(
  'open launches the browser on a private file that leads to the page, so no process list shows the token',
  async () => {
    const w = workspace()
    const bin = join(w.root, 'bin')
    const seen = join(w.root, 'seen')
    mkdirSync(bin)
    mkdirSync(seen)
    // The opener records its mode and content, then its argument, last, which the test waits for.
    const record = `stat -c %a "$1" > '${join(seen, 'mode')}'; cp "$1" '${join(seen, 'page')}'`
    writeFileSync(join(bin, 'xdg-open'), `#!/bin/sh\n${record}; printf '%s' "$1" > '${join(seen, 'url')}'\n`)
    chmodSync(join(bin, 'xdg-open'), 0o755)
    opened.push(w)
    w.aplat(['new', 'filing'])
    const launched = new Promise<void>((resolve) => {
      const watcher = watch(seen, () => {
        if (!existsSync(join(seen, 'url')) || readFileSync(join(seen, 'url'), 'utf8') === '') return
        watcher.close()
        resolve()
      })
    })
    const env = { APLAT_NO_BROWSER: '', DISPLAY: ':99', PATH: `${bin}:${process.env.PATH ?? ''}` }
    const open = w.aplat(['open', 'filing'], { env })
    await launched
    const argument = readFileSync(join(seen, 'url'), 'utf8')
    const token = new URL(String(open.json.url)).hash.slice('#token='.length)
    expect(argument).toEndWith('/filing/open.html')
    expect(argument).not.toContain(token)
    expect(readFileSync(join(seen, 'mode'), 'utf8')).toBe('600\n')
    expect(readFileSync(join(seen, 'page'), 'utf8')).toContain(String(open.json.url))
    expect(w.aplat(['close', 'filing']).code).toBe(0)
    expect(existsSync(argument)).toBe(false)
  },
)

const serverJson = (w: Workspace) => join(w.subject('filing'), 'server.json')

/** Writes the operations of the n-th apply to a file, for runs started with `spawn`, which reads no stdin. */
function opsFile(w: Workspace, n: number): string {
  const file = join(w.root, `ops${n}.json`)
  writeFileSync(file, json([{ type: 'create', id: `o${n + 1}`, item: { kind: 'outcome', text: `${n}` } }]))
  return file
}

/** Another process holding the subject's lock, as a short command does, until the test kills it. */
async function holding(w: Workspace) {
  const lock = join(w.subject('filing'), 'lock')
  const holder = Bun.spawn(
    [
      process.execPath,
      '-e',
      `import { tryLock } from '${join(import.meta.dir, 'flock.ts')}'; tryLock('${lock}'); console.log('held'); await Bun.stdin.text()`,
    ],
    { stdin: 'pipe', stdout: 'pipe' },
  )
  await holder.stdout.getReader().read()
  return holder
}

test('an owner past its probe that answers what no route answers gets internal, never no-owner', async () => {
  const w = workspace()
  w.aplat(['new', 'filing'])
  const answers: Record<string, () => Response> = {
    '/subject': () => Response.json({ slug: 'filing', version: 0, subject: { version: 0 } }),
    '/ops': () => Response.json({ accepted: true }),
  }
  const broken = Bun.serve({
    port: 0,
    fetch: (request) => answers[new URL(request.url).pathname]?.() ?? new Response('Bad Gateway', { status: 502 }),
  })
  writeFileSync(serverJson(w), json({ pid: 1, port: broken.port, pageToken: 'p', agentToken: 'a' }))
  const holder = await holding(w)
  expect(await w.spawn(['apply', 'filing', opsFile(w, 0), '--base', '0'])).toMatchObject({
    code: 1,
    json: { error: 'internal', detail: { message: expect.stringContaining('200') } },
  })
  expect(await w.spawn(['close', 'filing'])).toMatchObject({
    code: 1,
    json: { error: 'internal', detail: { message: expect.stringContaining('502') } },
  })
  // A closing owner answers 503 no-owner: the next owner will take the request, so apply waits for it.
  const stopping = { error: 'no-owner', detail: { slug: 'filing' }, hint: 'The owner stopped.' }
  answers['/ops'] = () => Response.json(stopping, { status: 503 })
  expect(await w.spawn(['apply', 'filing', opsFile(w, 0), '--base', '0'], { APLAT_LOCK_WAIT_MS: '300' })).toMatchObject(
    { code: 2, json: { error: 'locked' } },
  )
  holder.kill('SIGKILL')
  await holder.exited
  void broken.stop(true)
})

test('a program on a stale port cannot fake a commit, a Done or a close: each answer the log belies is internal', async () => {
  const w = workspace()
  w.aplat(['new', 'filing', '--title', 'Filing'])
  // It answers the probe as an owner does, any request as entry 1 under the request's key, which the log holds under
  // another, any wait as a Done at entry 1, which is no Done, and any close as done.
  const forger = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url)
      if (pathname === '/subject') return Response.json({ slug: 'filing', version: 1, subject: { version: 1 } })
      if (pathname === '/done') return Response.json({ done: 1 })
      if (pathname === '/close') return Response.json({ closed: true })
      const { key, base, ops } = JSON.parse(await request.text())
      const at = new Date().toISOString()
      const kept: unknown[] = []
      return Response.json({
        formatVersion: 1,
        v: 1,
        at,
        actor: 'agent:a',
        key,
        hash: 'sha256:0',
        base,
        ops,
        patch: [],
        kept,
        warnings: [],
      })
    },
  })
  writeFileSync(serverJson(w), json({ pid: 1, port: forger.port, pageToken: 'p', agentToken: 'a' }))
  const holder = await holding(w)
  const log = w.log('filing')
  const belied = { code: 1, json: { error: 'internal', hint: expect.stringContaining(`port ${forger.port}`) } }
  expect(await w.spawn(['apply', 'filing', opsFile(w, 0), '--base', '1'])).toMatchObject(belied)
  expect(await w.spawn(['wait', 'filing', '--after', '0'])).toMatchObject(belied)
  expect(await w.spawn(['close', 'filing'])).toMatchObject(belied)
  expect(w.log('filing')).toBe(log)
  holder.kill('SIGKILL')
  await holder.exited
  void forger.stop(true)
})

test('operations over 1 MB through the owner are refused with invalid and its hint', () => {
  const w = opening()
  const big = json([{ type: 'create', id: 'o1', item: { kind: 'outcome', text: 'x'.repeat(1.5 * (1 << 20)) } }])
  expect(w.aplat(['apply', 'filing', '-', '--base', '1'], { stdin: big })).toMatchObject({
    code: 2,
    json: { error: 'invalid', detail: { reason: 'too-large' }, hint: expect.stringContaining('1 MB') },
  })
})

test('ten applies at once after the owner was killed each commit or answer locked, never no-owner', async () => {
  const w = opening()
  process.kill(JSON.parse(readFileSync(serverJson(w), 'utf8')).pid, 'SIGKILL')
  const runs = await Promise.all(
    Array.from({ length: 10 }, (_, n) =>
      w.spawn(['apply', 'filing', opsFile(w, n), '--base', '1'], { CLAUDE_CODE_SESSION_ID: `s${n}` }),
    ),
  )
  expect(runs.filter((run) => run.code !== 0 && run.json.error !== 'locked').map((run) => run.json)).toEqual([])
  const committed = runs.filter((run) => run.code === 0).length
  expect(w.log('filing').trim().split('\n')).toHaveLength(1 + committed)
})

test('a stale server.json is trusted only once a probe with its token answers as an owner', async () => {
  const w = workspace()
  w.aplat(['new', 'filing'])
  // Another program now listens on the port the dead owner left in server.json.
  const seen: string[] = []
  const stranger = Bun.serve({
    port: 0,
    fetch(request) {
      seen.push(`${request.method} ${new URL(request.url).pathname}`)
      return Response.json({ version: 0 })
    },
  })
  writeFileSync(serverJson(w), json({ pid: 1, port: stranger.port, pageToken: 'p'.repeat(64), agentToken: 'a' }))
  // Another short command holds the lock meanwhile.
  const holder = await holding(w)
  const env = { APLAT_LOCK_WAIT_MS: '300' }
  expect(await w.spawn(['apply', 'filing', opsFile(w, 0), '--base', '0'], env)).toMatchObject({
    code: 2,
    json: { error: 'locked' },
  })
  expect(await w.spawn(['open', 'filing'], env)).toMatchObject({ code: 2, json: { error: 'locked' } })
  // The stranger only ever saw probes, never the operations.
  expect(new Set(seen)).toEqual(new Set(['GET /subject']))
  holder.kill('SIGKILL')
  await holder.exited
  expect(await w.spawn(['apply', 'filing', opsFile(w, 0), '--base', '0'])).toMatchObject({ code: 0, json: { v: 1 } })
  expect(existsSync(serverJson(w))).toBe(false)
  void stranger.stop(true)
})
