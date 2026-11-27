// `mise run evals -- <claude plugin eval options>`: runs the skill's cases and keeps what each run produced.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dir, '../..')
const results = join(ROOT, 'plugin/evals/results', new Date().toISOString().replaceAll(':', '-'))
// A run may write only its own folders, and its sandbox denies all of /tmp, so they must live outside it.
const scratch = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'aplat', 'evals')
mkdirSync(results, { recursive: true })
mkdirSync(scratch, { recursive: true })

const run = (command: string[], env: Record<string, string> = {}) =>
  Bun.spawnSync(command, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['inherit', 'inherit', 'inherit'] })

// A run does not put the plugin's bin/ on PATH and sees only the plugin's folder: the compiled CLI goes inside it.
if (run(['bun', 'build', '--compile', 'packages/cli/src/main.ts', '--outfile', 'plugin/.eval/aplat']).exitCode !== 0) {
  process.exit(1)
}
console.log(`Running the suite; it prints nothing until it ends. Results: ${results}`)
const suite = run(
  ['claude', 'plugin', 'eval', 'plugin', '--ablation', 'none', '--allow-tools', 'Bash', 'Write', '--trust-plugin']
    .concat(['--no-publish', '--keep-temp', '--json', join(results, 'suite.json'), '--output-dir', results])
    .concat(process.argv.slice(2)),
  { TMPDIR: scratch, PATH: `${join(ROOT, 'plugin/.eval')}:${process.env.PATH}` },
)
if (!existsSync(join(results, 'suite.json'))) process.exit(1)

// Keep each run's final message and graph, then delete the run's home and Claude config, which the suite kept.
const { cases }: { cases: { name: string; arms: { with: { tracePath: string }[] } }[] } = JSON.parse(
  readFileSync(join(results, 'suite.json'), 'utf8'),
)
for (const { name, arms } of cases) {
  for (const [index, { tracePath }] of arms.with.entries()) {
    const kept = dirname(dirname(tracePath))
    const to = join(results, 'runs', name, String(index + 1))
    mkdirSync(to, { recursive: true })
    if (!kept.startsWith(scratch) || !existsSync(kept)) continue
    const trace: { type: string; result?: string }[] = readFileSync(tracePath, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const last = trace.findLast((line) => line.type === 'result')
    if (last?.result) writeFileSync(join(to, 'final.md'), last.result)
    const sealed = join(kept, 'sealed')
    chmodSync(kept, 0o700)
    if (existsSync(sealed)) chmodSync(sealed, 0o700)
    const graph = join(sealed, 'home/cwd/graph.json')
    if (existsSync(graph)) copyFileSync(graph, join(to, 'graph.json'))
    rmSync(kept, { recursive: true, force: true })
  }
}
process.exit(suite.exitCode)
