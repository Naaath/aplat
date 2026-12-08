// Test support: a throwaway git repository and home, and the real `aplat` command run in them.
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { z } from 'zod'
import { ANSWERS } from './errors.ts'

export const MAIN = join(import.meta.dir, 'main.ts')

const made: string[] = []
// Refusals of runs whose command does not declare them in ANSWERS (packages/cli/src/errors.ts).
const undeclared: string[] = []

/**
 * Removes every directory `temporary` made, then fails the test if a run answered a refusal its command does not
 * declare: each test file runs it after each test.
 */
export function cleanup(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
  const found = undeclared.splice(0)
  if (found.length > 0) throw new Error(`a refusal missing from ANSWERS: ${found.join('; ')}`)
}

export function temporary(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'aplat-test-')))
  made.push(dir)
  return dir
}

export type Run = {
  code: number | null
  signal: string | null
  out: string
  err: string
  json: Record<string, unknown>
}

// The test's environment, without what would change the command's behaviour.
function environment(home: string, extra: Record<string, string>): Record<string, string> {
  const inherited = Object.entries(process.env).flatMap(([key, value]) =>
    value === undefined ||
    key.startsWith('APLAT_') ||
    key.startsWith('GIT_') ||
    key === 'CLAUDE_CODE_SESSION_ID' ||
    key === 'CODEX_SESSION_ID'
      ? []
      : [[key, value]],
  )
  return { ...Object.fromEntries(inherited), HOME: home, CLAUDE_CODE_SESSION_ID: 'a', APLAT_NO_BROWSER: '1', ...extra }
}

const signalOf = (signal: number | string | null | undefined) =>
  signal === null || signal === undefined ? null : String(signal)

const parse = (out: string): Record<string, unknown> => {
  try {
    return JSON.parse(out)
  } catch {
    return {}
  }
}

/** Every refusal of a run is one its command declares in ANSWERS, or `usage` or `internal`, which any may answer. */
function answered(args: string[], run: Run): Run {
  const declared = ANSWERS[args[0] ?? '']
  const allowed: unknown[] = [...(declared ?? []), 'usage', 'internal']
  if (declared && run.code !== 0 && run.signal === null && !allowed.includes(run.json.error)) {
    undeclared.push(`aplat ${args.join(' ')} answered ${String(run.json.error)}, not one of ${allowed.join(', ')}`)
  }
  return run
}

/** A git repository with its own home, and `aplat` run inside it. */
export function workspace() {
  const root = temporary()
  const home = join(root, 'home')
  const repo = join(root, 'repo')
  Bun.spawnSync(['git', 'init', '-q', repo], { env: environment(home, {}) })
  const options = (env: Record<string, string>, cwd: string) => ({ cwd, env: environment(home, env) })
  return {
    root,
    home,
    repo,
    subject: (slug: string) => join(repo, '.git', 'aplat', slug),
    log: (slug: string) => readFileSync(join(repo, '.git', 'aplat', slug, 'log.jsonl'), 'utf8'),
    git: (...args: string[]) => Bun.spawnSync(['git', ...args], options({}, repo)),
    /** Runs `aplat` and waits for it. */
    aplat(
      args: string[],
      { stdin = '', env = {}, cwd = repo }: { stdin?: string; env?: Record<string, string>; cwd?: string } = {},
    ): Run {
      const run = Bun.spawnSync([process.execPath, MAIN, ...args], { ...options(env, cwd), stdin: Buffer.from(stdin) })
      const out = run.stdout.toString()
      const err = run.stderr.toString()
      return answered(args, { code: run.exitCode, signal: signalOf(run.signalCode), out, err, json: parse(out) })
    },
    /** Starts `aplat` without waiting, for runs that overlap. */
    async spawn(args: string[], env: Record<string, string> = {}): Promise<Run> {
      const child = Bun.spawn([process.execPath, MAIN, ...args], {
        ...options(env, repo),
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
      await child.exited
      return answered(args, { code: child.exitCode, signal: signalOf(child.signalCode), out, err, json: parse(out) })
    },
  }
}

export type Workspace = ReturnType<typeof workspace>

/** The operations that create the filing example of docs/format.md, as an agent writes them. */
export const FILING = [
  { type: 'create', id: 'o3', item: { kind: 'outcome', text: 'Manual filing on the portal' } },
  { type: 'create', id: 'o4', item: { kind: 'outcome', text: 'API filing' } },
  { type: 'create', id: 'o5', item: { kind: 'outcome', text: 'Batch filing' } },
  { type: 'create', id: 'f2', item: fork('Does every funder have an API?', 'o4', 'o5') },
  { type: 'create', id: 'f1', item: fork('Does the filing leave without a manual step?', 'f2', 'o3') },
]

export function fork(text: string, yes: string | null, no: string | null) {
  return {
    kind: 'fork',
    text,
    decidedBy: 'user',
    irreversible: false,
    premortem: null,
    recommended: null,
    chosen: null,
    branches: [
      { label: 'Yes', to: yes },
      { label: 'No', to: no },
    ],
  }
}

export const json = (value: unknown) => JSON.stringify(value)

/** The `v` of an entry the server answered. */
export const versionOf = (answer: unknown): number => z.object({ v: z.number() }).parse(answer).v

const outcomeItem = { kind: 'outcome', text: 'Manual filing', at: null }
const forkItem = fork('Without a manual step?', null, null)

/** Operations whose shape the boundary refuses before the engine sees them, each named by what is wrong. */
export const MALFORMED: Record<string, unknown[]> = {
  'an id that reads as the title': [{ type: 'create', id: 'title', item: outcomeItem }],
  'an id that reads as the framing': [{ type: 'delete', id: 'framing' }],
  'an id holding a dot': [{ type: 'delete', id: 'a.b' }],
  'a path to an object prototype field': [{ type: 'set', path: 'o3.constructor', value: 'x' }],
  'a path to __proto__': [{ type: 'set', path: 'o3.__proto__', value: {} }],
  'a path to a field no item has': [{ type: 'set', path: 'o3.colour', value: 'red' }],
  'a fork with three branches': [
    { type: 'create', id: 'f1', item: { ...forkItem, branches: [...forkItem.branches, { label: 'Maybe', to: null }] } },
  ],
  'a fork with one branch': [
    { type: 'create', id: 'f1', item: { ...forkItem, branches: forkItem.branches.slice(0, 1) } },
  ],
  'an item with a field the format lacks': [{ type: 'create', id: 'o3', item: { ...outcomeItem, colour: 'red' } }],
  'an item with a __proto__ key': [
    { type: 'create', id: 'o3', item: { ...outcomeItem, ['__proto__']: { kind: 'fork' } } },
  ],
  'an item of an unknown kind': [{ type: 'create', id: 'b1', item: { ...outcomeItem, kind: 'box' } }],
  'an operation with a field the format lacks': [{ type: 'delete', id: 'o3', force: true }],
  'a branch index of 2': [{ type: 'connect', fork: 'f1', branch: 2, to: null }],
  'an unknown operation': [{ type: 'rename', id: 'o3', text: 'x' }],
  'no operation at all': [],
}
