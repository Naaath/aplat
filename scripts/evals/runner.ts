// Agent-agnostic eval runner for `plugin/evals/`: runs the skill's cases through any coding agent CLI
// (`codex`, `claude`, or a custom `--cmd` such as `agy` / `gemini`), grades outputs, and writes the exact
// `suite.json` + `runs/<case>/<n>/{final.md,graph.json}` layout that `judge.ts` and `ratify.ts` consume.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { judge, runDir } from './judge.ts'
import { oneAtATime } from './panel.ts'

const ROOT = resolve(import.meta.dir, '../..')
const EVALS_DIR = join(ROOT, 'plugin/evals')
const SKILL_PATH = join(ROOT, 'plugin/skills/aplat/SKILL.md')

export type GraderSpec = {
  name: string
  type: 'regex' | 'tool_used'
  pattern?: string
  flags?: string
  match?: 'contains' | 'not_contains'
  target?: { source: 'file' | 'output'; path?: string }
  tool?: string
  input_match?: string
}

export type EvalCase = {
  name: string
  /** Path relative to `plugin/`, e.g. `evals/laptop/leans-a`. */
  dir: string
  prompt: string
  timeoutSeconds: number
  graders: GraderSpec[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseFrontmatter(raw: string): { meta: Record<string, unknown>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw)
  if (!match) return { meta: {}, body: raw.trim() }
  const parsed = Bun.YAML.parse(match[1] ?? '')
  return { meta: isRecord(parsed) ? parsed : {}, body: (match[2] ?? '').trim() }
}

function parseGrader(raw: unknown, fallbackName: string): GraderSpec | null {
  if (!isRecord(raw)) return null
  const type = raw.type === 'regex' || raw.type === 'tool_used' ? raw.type : null
  if (!type) return null
  const name = typeof raw.name === 'string' ? raw.name : fallbackName
  const rawTarget = isRecord(raw.target) ? raw.target : null
  const target: GraderSpec['target'] =
    rawTarget && (rawTarget.source === 'file' || rawTarget.source === 'output')
      ? { source: rawTarget.source, path: typeof rawTarget.path === 'string' ? rawTarget.path : undefined }
      : undefined
  return {
    name,
    type,
    pattern: typeof raw.pattern === 'string' ? raw.pattern : undefined,
    flags: typeof raw.flags === 'string' ? raw.flags : undefined,
    match: raw.match === 'not_contains' ? 'not_contains' : 'contains',
    target,
    tool: typeof raw.tool === 'string' ? raw.tool : undefined,
    input_match: typeof raw.input_match === 'string' ? raw.input_match : undefined,
  }
}

/** Discovers all eval cases under `evalsDir` (both paired `case.yaml` and standalone `prompt.md`). */
export function discoverCases(evalsDir = EVALS_DIR, pluginRoot = join(ROOT, 'plugin')): EvalCase[] {
  const found: EvalCase[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'results' || entry.name === 'graders') continue
      const full = join(dir, entry.name)
      const caseYaml = join(full, 'case.yaml')
      const promptMd = join(full, 'prompt.md')
      if (existsSync(caseYaml)) {
        const parsed = Bun.YAML.parse(readFileSync(caseYaml, 'utf8'))
        if (isRecord(parsed) && isRecord(parsed.execution) && typeof parsed.execution.prompt === 'string') {
          const name = typeof parsed.name === 'string' ? parsed.name : basename(full)
          const rawGraders = Array.isArray(parsed.graders) ? parsed.graders : []
          const graders = rawGraders.flatMap((g, i) => {
            const spec = parseGrader(g, `grader-${i + 1}`)
            return spec ? [spec] : []
          })
          found.push({
            name,
            dir: relative(pluginRoot, full).replaceAll('\\', '/'),
            prompt: parsed.execution.prompt,
            timeoutSeconds:
              typeof parsed.execution.timeout_seconds === 'number' ? parsed.execution.timeout_seconds : 900,
            graders,
          })
        }
        continue
      }
      if (existsSync(promptMd)) {
        const { meta, body } = parseFrontmatter(readFileSync(promptMd, 'utf8'))
        const gradersDir = join(full, 'graders')
        const graders: GraderSpec[] = existsSync(gradersDir)
          ? readdirSync(gradersDir)
              .filter((f) => f.endsWith('.md'))
              .toSorted()
              .flatMap((f) => {
                const { meta: gMeta } = parseFrontmatter(readFileSync(join(gradersDir, f), 'utf8'))
                const spec = parseGrader(gMeta, f.replace(/\.md$/, ''))
                return spec ? [spec] : []
              })
          : []
        found.push({
          name: basename(full),
          dir: relative(pluginRoot, full).replaceAll('\\', '/'),
          prompt: body,
          timeoutSeconds: typeof meta.timeout_seconds === 'number' ? meta.timeout_seconds : 900,
          graders,
        })
        continue
      }
      walk(full)
    }
  }
  walk(evalsDir)
  return found.toSorted((a, b) => a.name.localeCompare(b.name))
}

/** Evaluates a case's graders against the workspace files and final message. */
export function gradeRun(
  graders: readonly GraderSpec[],
  workDir: string,
  finalMessage: string,
): { name: string; passed: boolean }[] {
  return graders.flatMap((grader) => {
    if (grader.type === 'tool_used') {
      // Non-Claude harnesses do not emit Claude's internal Skill/Bash tool schema.
      // Check observable workspace artifacts for file-based apply, and skip harness-internal Skill checks.
      if (grader.name === 'applied-from-file') {
        const hasAplatJson = readdirSync(workDir).some((f) => f.endsWith('.aplat.json'))
        return [{ name: grader.name, passed: hasAplatJson }]
      }
      return []
    }
    if (!grader.pattern) return [{ name: grader.name, passed: false }]
    let text = finalMessage
    if (grader.target?.source === 'file' && grader.target.path) {
      const targetPath = join(workDir, grader.target.path)
      if (!existsSync(targetPath)) return [{ name: grader.name, passed: false }]
      text = readFileSync(targetPath, 'utf8')
    }
    const matched = new RegExp(grader.pattern, grader.flags ?? '').test(text)
    const passed = grader.match === 'not_contains' ? !matched : matched
    return [{ name: grader.name, passed }]
  })
}

export type RunnerKind = 'codex' | 'claude' | 'command'

function buildPrompt(skillText: string, userPrompt: string): string {
  return [
    'Follow the aplat skill instructions below to complete the user request.',
    '',
    '<skill name="aplat">',
    skillText,
    '</skill>',
    '',
    'User request:',
    userPrompt,
  ].join('\n')
}

async function executeAgent(
  runner: RunnerKind,
  prompt: string,
  workDir: string,
  env: Record<string, string>,
  options: { model?: string; cmd?: string; timeoutMs: number },
): Promise<{ finalMessage: string; error: string | null }> {
  let command: string[]
  const outFile = join(workDir, '.eval-final.md')
  if (runner === 'codex') {
    command = [
      'codex',
      'exec',
      '--skip-git-repo-check',
      '--ephemeral',
      '--full-auto',
      ...(options.model ? ['-m', options.model] : []),
      '-o',
      outFile,
      '-C',
      workDir,
      '-',
    ]
  } else if (runner === 'claude') {
    command = [
      'claude',
      '-p',
      '--permission-mode',
      'bypassPermissions',
      ...(options.model ? ['--model', options.model] : []),
    ]
  } else {
    if (!options.cmd) return { finalMessage: '', error: '--cmd is required when --runner command' }
    command = ['sh', '-c', options.cmd]
  }

  const child = Bun.spawn(command, {
    cwd: workDir,
    env,
    stdin: new Blob([prompt]),
    stdout: 'pipe',
    stderr: 'pipe',
    detached: true,
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // Already exited.
    }
  }, options.timeoutMs)
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  clearTimeout(timer)
  const finalMessage = existsSync(outFile) ? readFileSync(outFile, 'utf8') : stdout.trim()
  if (timedOut) return { finalMessage, error: `timed out after ${options.timeoutMs / 1000}s` }
  if (code !== 0) return { finalMessage, error: `${command[0]} exited ${code}: ${stderr.trim().slice(-300)}` }
  return { finalMessage, error: null }
}

/** Matches a simple glob pattern (`*` wildcard) against a case name. */
export function matchesFilter(name: string, pattern?: string): boolean {
  if (!pattern) return true
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')
  return new RegExp(`^${escaped}$`).test(name)
}

export async function runSuite(options: {
  runner: RunnerKind
  model?: string
  cmd?: string
  caseFilter?: string
  runs: number
  skipJudge: boolean
  label?: string
  binPath: string
  resultsDir: string
}): Promise<number> {
  const skillText = readFileSync(SKILL_PATH, 'utf8')
  const cases = discoverCases().filter((c) => matchesFilter(c.name, options.caseFilter))
  if (cases.length === 0) {
    console.error(`No eval cases matched ${options.caseFilter ?? '*'}.`)
    return 2
  }
  mkdirSync(options.resultsDir, { recursive: true })
  const binDir = resolve(options.binPath, '..')

  const suiteCases = await oneAtATime(
    cases.map((evalCase) => async () => {
      const withArms = await oneAtATime(
        Array.from({ length: options.runs }, (_, index) => async () => {
          const run = index + 1
          const scratch = mkdtempSync(join(tmpdir(), `aplat-eval-${evalCase.name}-`))
          const home = join(scratch, 'home')
          const work = join(scratch, 'work')
          mkdirSync(home, { recursive: true })
          mkdirSync(work, { recursive: true })
          try {
            const env: Record<string, string> = {
              ...Object.fromEntries(Object.entries(process.env).flatMap(([k, v]) => (v === undefined ? [] : [[k, v]]))),
              HOME: home,
              PATH: `${binDir}:${process.env.PATH ?? ''}`,
              APLAT_SESSION: `eval-${evalCase.name}-${run}`,
              APLAT_NO_BROWSER: '1',
            }
            const { finalMessage, error } = await executeAgent(
              options.runner,
              buildPrompt(skillText, evalCase.prompt),
              work,
              env,
              { model: options.model, cmd: options.cmd, timeoutMs: evalCase.timeoutSeconds * 1000 },
            )
            const graders = gradeRun(evalCase.graders, work, finalMessage)
            const dest = runDir(options.resultsDir, evalCase.name, run)
            mkdirSync(dest, { recursive: true })
            if (finalMessage) writeFileSync(join(dest, 'final.md'), finalMessage)
            const graphPath = join(work, 'graph.json')
            if (existsSync(graphPath)) copyFileSync(graphPath, join(dest, 'graph.json'))
            return { error, tracePath: dest, graders }
          } finally {
            rmSync(scratch, { recursive: true, force: true })
          }
        }),
      )
      return { name: evalCase.name, dir: evalCase.dir, promptMarkdown: evalCase.prompt, arms: { with: withArms } }
    }),
  )

  writeFileSync(
    join(options.resultsDir, 'suite.json'),
    JSON.stringify(
      {
        runner: options.runner,
        model: options.model ?? options.label ?? options.runner,
        costUsd: 0,
        cases: suiteCases,
      },
      null,
      2,
    ),
  )
  console.log(`Suite written to ${options.resultsDir}`)
  return options.skipJudge ? 0 : judge(options.resultsDir)
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      runner: { type: 'string', default: 'codex' },
      model: { type: 'string' },
      cmd: { type: 'string' },
      case: { type: 'string' },
      runs: { type: 'string', default: '3' },
      label: { type: 'string' },
      'skip-judge': { type: 'boolean', default: false },
    },
  })
  const runner = values.runner
  if (runner !== 'codex' && runner !== 'claude' && runner !== 'command') {
    console.error('--runner must be codex, claude, or command')
    process.exit(2)
  }
  const binPath = join(ROOT, 'plugin/.eval/aplat')
  const built = Bun.spawnSync(['bun', 'build', '--compile', 'packages/cli/src/main.ts', '--outfile', binPath], {
    cwd: ROOT,
    stdio: ['inherit', 'inherit', 'inherit'],
  })
  if (built.exitCode !== 0) process.exit(1)
  const stamp = `${new Date().toISOString().replaceAll(':', '-')}-${values.label ?? values.model ?? runner}`
  const resultsDir = join(EVALS_DIR, 'results', stamp)
  process.exit(
    await runSuite({
      runner,
      model: values.model,
      cmd: values.cmd,
      caseFilter: values.case,
      runs: Math.max(1, Number(values.runs) || 1),
      skipJudge: values['skip-judge'],
      label: values.label,
      binPath,
      resultsDir,
    }),
  )
}
