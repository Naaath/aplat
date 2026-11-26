// Test support: a throwaway git repository and home, and the real `aplat` command run in them.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'

export const MAIN = join(import.meta.dir, 'main.ts')

const made: string[] = []

/** Removes every directory `temporary` made: each test file runs it after each test. */
export function cleanup(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}

export function temporary(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aplat-test-'))
  made.push(dir)
  return dir
}

export type Run = { code: number | null; signal: string | null; out: string; json: Record<string, unknown> }

// The test's environment, without what would change the command's behaviour.
function environment(home: string, extra: Record<string, string>): Record<string, string> {
  const inherited = Object.entries(process.env).flatMap(([key, value]) =>
    value === undefined || key.startsWith('APLAT_') || key.startsWith('GIT_') || key === 'CLAUDE_CODE_SESSION_ID'
      ? []
      : [[key, value]],
  )
  return { ...Object.fromEntries(inherited), HOME: home, CLAUDE_CODE_SESSION_ID: 'a', ...extra }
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
      return { code: run.exitCode, signal: signalOf(run.signalCode), out, json: parse(out) }
    },
    /** Starts `aplat` without waiting, for runs that overlap. */
    async spawn(args: string[], env: Record<string, string> = {}): Promise<Run> {
      const child = Bun.spawn([process.execPath, MAIN, ...args], { ...options(env, repo), stdout: 'pipe' })
      const out = await new Response(child.stdout).text()
      await child.exited
      return { code: child.exitCode, signal: signalOf(child.signalCode), out, json: parse(out) }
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
