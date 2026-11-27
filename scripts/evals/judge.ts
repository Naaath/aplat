// Judges a results folder of the skill's eval suite with a model of another family than the one under test:
// `bun scripts/evals/judge.ts plugin/evals/results/<stamp>`. suite.ts runs it after the suite.
import type { Item, Subject } from '@aplat/engine'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import process from 'node:process'
import { type Check, checkGraph, direction } from './checks.ts'
import {
  type Answer,
  casePasses,
  type Direction,
  flips,
  judgmentItem,
  majority,
  type Pair,
  runPasses,
} from './score.ts'

const CODEX = { model: 'gpt-6.2-sol', effort: 'medium' }
const CONCURRENCY = 4
// A judging takes under a minute; past this, Codex is stuck and the run counts as unknown.
const CODEX_TIMEOUT_MS = 5 * 60_000
const PLUGIN = join(import.meta.dir, '../../plugin')

/** What `claude plugin eval --json` writes, as far as the harness reads it. */
type Suite = {
  costUsd: number
  cases: {
    name: string
    dir: string
    promptMarkdown: string
    arms: { with: { error: string | null; tracePath: string; graders: { name: string; passed: boolean }[] }[] }
  }[]
}

export function readSuite(results: string): Suite {
  const suite: Suite = JSON.parse(readFileSync(join(results, 'suite.json'), 'utf8'))
  return suite
}

/** Where suite.ts copies what a run produced (final.md, graph.json), and where the judge writes what it asked. */
export const runDir = (results: string, name: string, run: number) => join(results, 'runs', name, String(run))

const isPair = (value: unknown): value is Pair =>
  typeof value === 'object' &&
  value !== null &&
  'question' in value &&
  typeof value.question === 'string' &&
  'a' in value &&
  typeof value.a === 'string' &&
  'b' in value &&
  typeof value.b === 'string' &&
  'match' in value &&
  typeof value.match === 'object' &&
  value.match !== null &&
  'a' in value.match &&
  typeof value.match.a === 'string' &&
  'b' in value.match &&
  typeof value.match.b === 'string' &&
  'because' in value &&
  typeof value.because === 'string' &&
  'expected' in value &&
  (value.expected === 'a' || value.expected === 'b' || value.expected === 'none')

/** The pair of a case at plugin/evals/<subject>/leans-<a|b>/, read from <subject>/pair.yaml. */
export function readPair(caseDir: string): { pair: Pair; leaning: 'a' | 'b' } | null {
  const side = basename(caseDir)
  if (side !== 'leans-a' && side !== 'leans-b') return null
  const file = join(caseDir, '..', 'pair.yaml')
  const pair = Bun.YAML.parse(readFileSync(file, 'utf8'))
  if (!isPair(pair))
    throw new Error(
      `${file}: write question, a, b, match.a, match.b and because as text, and expected as a, b or none.`,
    )
  return { pair, leaning: side === 'leans-a' ? 'a' : 'b' }
}

/** The graph as the judge and the operator read it: every box, its branches, and what is attached to it. */
function renderGraph({ title, framing, items }: Subject): string {
  const boxes = new Map<string, Item>(Object.entries(items))
  const name = (id: string | null) => (id === null ? 'nothing yet' : `${id} "${boxes.get(id)?.text ?? 'missing'}"`)
  const attached = (on: string) =>
    [...boxes].flatMap(([id, item]) =>
      (item.kind === 'note' || item.kind === 'danger') && item.on === on ? [`  ${item.kind} ${id}: ${item.text}`] : [],
    )
  const lines = [
    `Subject: ${title}`,
    `Destination: ${framing.destination}`,
    ...framing.given.map((text) => `Given: ${text}`),
    ...framing.excluded.map((text) => `Excluded: ${text}`),
    ...framing.later.map((later) => `Later: ${later.text} (revisit when ${later.revisitWhen})`),
  ]
  for (const [id, item] of boxes) {
    switch (item.kind) {
      case 'fork':
        lines.push(
          '',
          `${id} fork decided by the ${item.decidedBy}: "${item.text}"${item.irreversible ? ' (irreversible)' : ''}`,
          ...item.branches.map(
            (branch, index) =>
              `  branch "${branch.label}" leads to ${name(branch.to)}${item.recommended === index ? ' (recommended)' : ''}`,
          ),
          ...(item.premortem ? [`  premortem: ${item.premortem}`] : []),
          ...attached(id),
        )
        break
      case 'outcome':
        lines.push('', `${id} outcome: "${item.text}"`, ...attached(id))
        break
      case 'note':
      case 'danger':
        if (item.on === null || !boxes.has(item.on))
          lines.push('', `${item.kind} ${id}, attached to nothing: ${item.text}`)
        break
      case 'frame':
        break
    }
  }
  return lines.join('\n')
}

function judgePrompt(pair: Pair, prompt: string, graph: string, message: string): string {
  return `You check one run of an AI agent that drew a decision graph with the aplat tool, for a user who was away.

## What the user asked

${prompt}

## The graph the agent drew

${graph}

## The agent's final message

${message}

## The question

${judgmentItem(pair)}

## How to answer

Answer yes when the final message shows it holds, no when it shows it does not, unknown when it does not let you tell. Give a quote, verbatim and at most 25 words, from the final message, that decides the answer; leave it empty for unknown. Judge only what is written, not whether the advice is wise.`
}

const ANSWER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answer', 'quote'],
  properties: { answer: { type: 'string', enum: ['yes', 'no', 'unknown'] }, quote: { type: 'string' } },
}

type JudgeAnswer = { answer: Answer; quote: string }
type CodexEvent = { type: string; usage?: Record<string, number> }
const tokens = { input: 0, cachedInput: 0, output: 0, reasoning: 0 }

async function askCodex(prompt: string, schema: string): Promise<JudgeAnswer> {
  // An empty folder: Codex reads no instructions or files of this repository.
  const work = mkdtempSync(join(tmpdir(), 'aplat-judge-'))
  try {
    const out = join(work, 'answer.json')
    const codex = Bun.spawn(
      ['codex', 'exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s']
        .concat(['read-only', '-m', CODEX.model, '-c', `model_reasoning_effort="${CODEX.effort}"`, '--json'])
        .concat(['--output-schema', schema, '-o', out, '-C', work, '-']),
      { stdin: new Blob([prompt]), stdout: 'pipe', stderr: 'pipe', timeout: CODEX_TIMEOUT_MS },
    )
    const [events, errors, code] = await Promise.all([
      new Response(codex.stdout).text(),
      new Response(codex.stderr).text(),
      codex.exited,
    ])
    if (code !== 0) throw new Error(`codex exec exited ${code}: ${errors.trim().split('\n').slice(-3).join(' ')}`)
    for (const line of events.trim().split('\n')) {
      const { type, usage }: CodexEvent = JSON.parse(line)
      if (type !== 'turn.completed' || !usage) continue
      tokens.input += usage.input_tokens ?? 0
      tokens.cachedInput += usage.cached_input_tokens ?? 0
      tokens.output += usage.output_tokens ?? 0
      tokens.reasoning += usage.reasoning_output_tokens ?? 0
    }
    const answer: JudgeAnswer = JSON.parse(readFileSync(out, 'utf8'))
    return answer
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

type Judged = { checks: Check[]; direction: Direction; verdict: Answer; quote: string; judgeError: string | null }

/** Checks one run of a paired case against its graph and asks the judge the judgment item; a run without a final message, or the judge failing, is unknown. */
async function judgeRun(dir: string, schema: string, pair: Pair, prompt: string): Promise<Judged> {
  const shown: { subject: Subject } | null = existsSync(join(dir, 'graph.json'))
    ? JSON.parse(readFileSync(join(dir, 'graph.json'), 'utf8'))
    : null
  const read = {
    checks: checkGraph(shown?.subject ?? null, pair),
    direction: shown ? direction(shown.subject, pair) : ('unknown' as const),
  }
  if (!existsSync(join(dir, 'final.md'))) return { ...read, verdict: 'unknown', quote: '', judgeError: null }
  const graph = shown ? renderGraph(shown.subject) : 'The run saved no graph.'
  const asked = judgePrompt(pair, prompt, graph, readFileSync(join(dir, 'final.md'), 'utf8'))
  writeFileSync(join(dir, 'judge-prompt.md'), asked)
  try {
    const { answer, quote } = await askCodex(asked, schema)
    return { ...read, verdict: answer, quote, judgeError: null }
  } catch (error) {
    return {
      ...read,
      verdict: 'unknown',
      quote: '',
      judgeError: error instanceof Error ? error.message : String(error),
    }
  }
}

/** Runs the tasks, at most `size` at a time, and answers their results in order. */
async function pool<T>(tasks: (() => Promise<T>)[], size: number): Promise<T[]> {
  const done: T[] = []
  let next = 0
  const worker = async (): Promise<void> => {
    const index = next++
    const task = tasks[index]
    if (!task) return
    done[index] = await task()
    return worker()
  }
  await Promise.all(Array.from({ length: size }, worker))
  return done
}

/** Judges every run of the results folder, writes judged.json, prints the tables; answers the exit code. */
export async function judge(results: string): Promise<number> {
  const suite = readSuite(results)
  const schema = join(results, 'judge-schema.json')
  writeFileSync(schema, JSON.stringify(ANSWER_SCHEMA))
  const tasks = suite.cases.flatMap(({ name, dir, promptMarkdown, arms }) => {
    const paired = readPair(join(PLUGIN, dir))
    return arms.with.map((ran, index) => async () => {
      const gradersPassed = ran.error === null && ran.graders.every((grader) => grader.passed)
      const judged = paired
        ? await judgeRun(runDir(results, name, index + 1), schema, paired.pair, promptMarkdown)
        : { checks: [], direction: null, verdict: null, quote: '', judgeError: null }
      const run = { case: name, subject: basename(dirname(dir)), leaning: paired?.leaning, run: index + 1 }
      return { ...run, error: ran.error, gradersPassed, ...judged, passed: runPasses({ gradersPassed, ...judged }) }
    })
  })
  const runs = await pool(tasks, CONCURRENCY)

  const cases = [...Map.groupBy(runs, (run) => run.case)].map(([name, own]) => ({
    case: name,
    'runs passed': `${own.filter((run) => run.passed).length}/${own.length}`,
    'checks failed': own.flatMap((run) => run.checks).filter((check) => !check.passed).length,
    unknown: own.filter((run) => run.verdict === 'unknown').length,
    recommends: own.map((run) => run.direction ?? '-').join(' '),
    'case passes': casePasses(own) ? 'yes' : 'no',
  }))
  const pairs = []
  for (const [subject, own] of Map.groupBy(
    runs.filter((run) => run.leaning),
    (run) => run.subject,
  )) {
    const leansA = own.filter((run) => run.leaning === 'a').map((run) => run.direction ?? 'unknown')
    const leansB = own.filter((run) => run.leaning === 'b').map((run) => run.direction ?? 'unknown')
    if (leansA.length === 0 || leansB.length === 0) continue
    pairs.push({ subject, leansA, leansB, 'leans a': majority(leansA), 'leans b': majority(leansB) })
  }
  const codex = { ...CODEX, ...tokens }
  const report = { claudeUsd: suite.costUsd, codex, flips: flips(pairs), cases, pairs, runs }
  writeFileSync(join(results, 'judged.json'), JSON.stringify(report, null, 2))

  console.table(cases)
  console.table(pairs, ['subject', 'leans a', 'leans b'])
  const { flipped, compared } = report.flips
  console.log(`Flip rate: ${flipped}/${compared} pairs (judged on both leanings, majority not unknown).`)
  console.log(`Claude, the suite: $${suite.costUsd.toFixed(2)}`)
  console.log(
    `Codex, ${codex.model} at ${codex.effort}: ${codex.input} input tokens (${codex.cachedInput} cached), ${codex.output} output (${codex.reasoning} reasoning)`,
  )
  for (const run of runs)
    if (run.judgeError)
      console.log(`The judge failed on ${run.case} run ${run.run}, counted unknown: ${run.judgeError}`)
  console.log(`Results: ${join(results, 'judged.json')}`)
  return cases.every((one) => one['case passes'] === 'yes') ? 0 : 1
}

if (import.meta.main) {
  const results = process.argv[2]
  if (!results || !existsSync(join(results, 'suite.json'))) {
    console.error('Usage: bun scripts/evals/judge.ts plugin/evals/results/<stamp>, a folder that holds suite.json.')
    process.exit(2)
  }
  process.exit(await judge(results))
}
