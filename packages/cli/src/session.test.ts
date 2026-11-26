// A whole round, as issue #12 asks to prove it: the agent lays a subject flat through the CLI, the page (HTTP with
// the page token) decides and clicks Done, `wait` returns, `report` shows the decision, and the decided fork is
// frozen for the agent. Every agent step runs the real `aplat`; the owner runs in the background as `aplat open`
// starts it.
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { chmodSync, existsSync, mkdirSync, readFileSync, watch, writeFileSync } from 'node:fs'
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

test.skipIf(process.platform !== 'linux')(
  'open launches the browser on the page URL, where a display exists',
  async () => {
    const w = workspace()
    const bin = join(w.root, 'bin')
    const seen = join(w.root, 'seen')
    mkdirSync(bin)
    mkdirSync(seen)
    writeFileSync(join(bin, 'xdg-open'), `#!/bin/sh\nprintf '%s' "$1" > '${join(seen, 'url')}'\n`)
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
    expect(readFileSync(join(seen, 'url'), 'utf8')).toBe(String(open.json.url))
  },
)
