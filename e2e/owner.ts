// A real owner for the flows: a throwaway git repository and home, the real `aplat` run in them as an agent runs
// it, and the page opened at the URL `aplat open` prints.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'

const MAIN = resolve(import.meta.dirname, '../packages/cli/src/main.ts')
const activeRoots = new Set<string>()

/** Kills any `aplat serve` owners still listed under `root` and removes `root` (#121). */
export function reapRoot(root: string): void {
  const aplatDir = join(root, 'repo', '.git', 'aplat')
  if (existsSync(aplatDir)) {
    for (const entry of readdirSync(aplatDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const serverFile = join(aplatDir, entry.name, 'server.json')
      if (!existsSync(serverFile)) continue
      try {
        const parsed: unknown = JSON.parse(readFileSync(serverFile, 'utf8'))
        if (typeof parsed === 'object' && parsed !== null && 'pid' in parsed && typeof parsed.pid === 'number') {
          process.kill(parsed.pid, 'SIGTERM')
        }
      } catch {
        // Already exited or unreadable.
      }
    }
  }
  rmSync(root, { recursive: true, force: true })
}

process.once('exit', () => {
  for (const root of activeRoots) reapRoot(root)
  activeRoots.clear()
})

type Run = { code: number | null; json: Record<string, unknown> }

const parse = (out: string): Record<string, unknown> => {
  try {
    return JSON.parse(out)
  } catch {
    return {}
  }
}

/** A fork the user decides, as an agent writes it: unplaced, undecided. */
export function fork(text: string, yes: string | null, no: string | null, fields: Record<string, unknown> = {}) {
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
    ...fields,
  }
}

export const outcome = (text: string) => ({ kind: 'outcome', text })

/** The agent's side of a subject: `aplat` in its own repository, the owner started by `open`. */
export function agent(slug = 'filing') {
  const base = process.env.APLAT_E2E_RUN_ROOT || tmpdir()
  const root = mkdtempSync(join(base, 'aplat-e2e-'))
  activeRoots.add(root)
  const repo = join(root, 'repo')
  const inherited = Object.entries(process.env).filter(([key]) => !key.startsWith('APLAT_') && !key.startsWith('GIT_'))
  const env = {
    ...Object.fromEntries(inherited),
    HOME: join(root, 'home'),
    APLAT_NO_BROWSER: '1',
    CLAUDE_CODE_SESSION_ID: 'agent',
  }
  spawnSync('git', ['init', '-q', repo], { env })
  const aplat = (args: string[], input = ''): Run => {
    const run = spawnSync('bun', [MAIN, ...args], { cwd: repo, env, input, encoding: 'utf8' })
    return { code: run.status, json: parse(run.stdout) }
  }
  const version = () => Number(aplat(['show', slug]).json.version)
  return {
    aplat,
    /** Applies operations on the subject as it stands, through the owner once one runs. */
    apply(ops: unknown[]): Run {
      return aplat(['apply', slug, '-', '--base', String(version())], JSON.stringify(ops))
    },
    /** Lays out a new subject and opens it: the page's URL, token in its fragment. */
    start(title: string, ops: unknown[]): string {
      aplat(['new', slug, '--title', title])
      this.apply(ops)
      return String(aplat(['open', slug]).json.url)
    },
    /** `aplat wait`, in the background: settles once the user clicks Done. */
    wait(after: number): Promise<Run> {
      const child = spawn('bun', [MAIN, 'wait', slug, '--after', String(after)], { cwd: repo, env })
      let out = ''
      child.stdout.on('data', (chunk: Buffer) => {
        out += chunk.toString()
      })
      return new Promise((done) => child.on('close', (code) => done({ code, json: parse(out) })))
    },
    stop() {
      aplat(['close', slug])
      activeRoots.delete(root)
      reapRoot(root)
    },
  }
}
