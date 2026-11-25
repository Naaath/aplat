// Model-checks the subject protocol in formal/ with TLC. Each module must hold every invariant of
// its .cfg on the spec (Break = "none"), except the findings listed below, which must still fail;
// each broken variant must fail the invariant it targets, which proves the invariant can fail.
// `bun scripts/tla.ts [name...]` runs only the checks whose module or variant contains a name.
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'

type Module = {
  // Invariants the spec breaks: findings reported in .claude/skills/subject-protocol/SKILL.md.
  findings: string[]
  // Each broken variant (a value of the module's Break constant) and the invariant it must fail.
  breaks: Record<string, string>
}

const MODULES: Record<string, Module> = {
  CommitProtocol: {
    findings: [],
    breaks: {
      'swap-5-6': 'AnsweredEntriesSurvive',
      'no-cut-on-start': 'NoGapNoDuplicate',
      'no-cut-back': 'NoGapNoDuplicate',
      'snapshot-first': 'SnapshotNeverAhead',
      'trust-snapshot': 'ServedSubjectIsReplay',
      'pid-lock': 'OneOwner',
      'no-key-lookup': 'KeyCommittedOnce',
    },
  },
  UndoRedo: {
    findings: ['UndoKeepsOthersPaths'],
    breaks: {
      'no-undo-conflict': 'UndoKeepsOthersMeaningfulPaths',
      'redo-original-patch': 'RedoReappliesOnlyReverted',
      'redo-pushes-itself': 'StacksFollowTheRules',
      'top-only': 'StuckNeverBlocks',
      'log-refusals': 'RefusalsWriteNothing',
    },
  },
  Conflicts: {
    findings: ['DecisionsLandOnTheDangersTheUserSaw'],
    breaks: {
      'decide-footprint-fork-only': 'DecisionsLandOnWhatTheUserSaw',
      'agent-changes-decided': 'DecidedContextFrozenForAgents',
      'context-stops-one-level': 'DecidedContextFrozenForAgents',
      'own-entries-conflict': 'OwnEntriesNeverConflict',
      'footprint-without-parents': 'EditsKeepTheirQuestion',
    },
  },
}

const TLA2TOOLS = {
  url: 'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar',
  sha256: '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88',
}

const root = resolve(import.meta.dir, '..')
const cache = join(root, 'node_modules/.cache/tla')
const jar = join(cache, 'tla2tools-1.7.4.jar')

async function fetchTlc() {
  if (existsSync(jar)) return
  const response = await fetch(TLA2TOOLS.url)
  if (!response.ok) throw new Error(`${TLA2TOOLS.url}: HTTP ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
  if (sha256 !== TLA2TOOLS.sha256) throw new Error(`${TLA2TOOLS.url}: SHA-256 ${sha256}, expected ${TLA2TOOLS.sha256}`)
  writeFileSync(jar, bytes)
}

type Check = { module: string; name: string; breakValue: string; invariants: string[]; mustFail?: string }

function checksOf(module: string, { findings, breaks }: Module): Check[] {
  const cfg = readFileSync(join(root, 'formal', `${module}.cfg`), 'utf8')
  const invariants: string[] = cfg.split(/^INVARIANTS$/m)[1]?.match(/\w+/g) ?? []
  for (const name of [...findings, ...Object.values(breaks)]) {
    if (!invariants.includes(name)) throw new Error(`formal/${module}.cfg has no invariant ${name}`)
  }
  return [
    { module, name: 'spec', breakValue: 'none', invariants: invariants.filter((name) => !findings.includes(name)) },
    ...findings.map((name) => ({
      module,
      name: `finding ${name}`,
      breakValue: 'none',
      invariants: [name],
      mustFail: name,
    })),
    ...Object.entries(breaks).map(([breakValue, name]) => ({
      module,
      name: breakValue,
      breakValue,
      invariants: [name],
      mustFail: name,
    })),
  ]
}

type Outcome = { ok: boolean; line: string }

async function run(check: Check, scratch: string): Promise<Outcome> {
  const id = `${check.module}-${check.name.replace(/\W+/g, '-')}`
  const cfg = readFileSync(join(root, 'formal', `${check.module}.cfg`), 'utf8')
    .replace(/^(\s*Break = ).*$/m, `$1"${check.breakValue}"`)
    .replace(/^INVARIANTS$[^]*/m, `INVARIANTS\n${check.invariants.map((name) => `    ${name}\n`).join('')}`)
  // TLC 1.7.4 reads a config only from the spec's folder, so each run gets a copy of both.
  const dir = join(scratch, id)
  mkdirSync(dir)
  copyFileSync(join(root, 'formal', `${check.module}.tla`), join(dir, `${check.module}.tla`))
  writeFileSync(join(dir, `${check.module}.cfg`), cfg)
  const started = performance.now()
  const output = await new Promise<string>((done, fail) => {
    const args = [`-Djava.io.tmpdir=${dir}`, '-XX:+UseParallelGC', '-cp', jar, 'tlc2.TLC', '-workers', '1']
    args.push('-metadir', join(dir, 'states'), '-config', `${check.module}.cfg`, `${check.module}.tla`)
    const tlc = spawn('java', args, { cwd: dir })
    let text = ''
    tlc.stdout.on('data', (chunk) => (text += chunk))
    tlc.stderr.on('data', (chunk) => (text += chunk))
    tlc.on('error', fail)
    tlc.on('close', () => done(text))
  })
  writeFileSync(join(cache, `${id}.out`), output)
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  const states = /([\d,]+) distinct states found, 0 states left on queue/.exec(output)?.[1] ?? '?'
  const violated = /Invariant (\w+) is violated/.exec(output)?.[1]
  const passed = output.includes('Model checking completed. No error has been found.')
  const where = `${check.module} ${check.name}`.padEnd(42)
  const out = `node_modules/.cache/tla/${id}.out`
  if (check.mustFail) {
    const ok = violated === check.mustFail
    const steps = output.match(/^State \d+:/gm)?.length ?? 0
    return {
      ok,
      line: ok
        ? `ok    ${where} ${check.mustFail} fails, ${steps}-state trace (${out}), ${seconds}s`
        : `FAIL  ${where} expected ${check.mustFail} to fail, got ${violated ?? (passed ? 'a pass' : 'an error')} (${out})`,
    }
  }
  return {
    ok: passed,
    line: passed
      ? `ok    ${where} ${check.invariants.length} invariants hold, ${states} states, ${seconds}s`
      : `FAIL  ${where} ${violated ? `${violated} is violated` : 'TLC error'} (${out})`,
  }
}

const filters = process.argv.slice(2)
const checks = Object.entries(MODULES)
  .flatMap(([module, spec]) => checksOf(module, spec))
  .filter((check) => !filters.length || filters.some((f) => check.module.includes(f) || check.name.includes(f)))
if (!checks.length) {
  console.error(`No check matches ${filters.join(' ')}`)
  process.exit(1)
}
mkdirSync(cache, { recursive: true })
await fetchTlc()
const scratch = mkdtempSync(join(cache, 'run-'))
const queue = [...checks]
const outcomes: Outcome[] = []
// One TLC per core, each taking the next check when it finishes.
const worker = async (): Promise<void> => {
  const check = queue.shift()
  if (!check) return
  const outcome = await run(check, scratch)
  console.log(outcome.line)
  outcomes.push(outcome)
  return worker()
}
try {
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), queue.length) }, worker))
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
const failed = outcomes.filter((outcome) => !outcome.ok)
if (failed.length) {
  console.error(`\n${failed.length} of ${outcomes.length} checks did not give the expected result.`)
  process.exit(1)
}
console.log(`\nAll ${outcomes.length} checks gave the expected result.`)
