// Judges a results folder of the skill's eval suite with a model of another family than the one under test:
// `bun scripts/evals/judge.ts plugin/evals/results/<stamp>`. suite.ts runs it after the suite.
import type { Item, Subject } from '@aplat/engine'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import process from 'node:process'
import { type Answer, casePasses, checklist, type Direction, flips, majority, type Pair, runPasses } from './score.ts'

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
  if (!isPair(pair)) throw new Error(`${file}: write question, a, b and because as text, and expected as a, b or none.`)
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
  const items = checklist(pair).map((item, index) => `${index + 1}. ${item}`)
  return `You check one run of an AI agent that drew a decision graph with the aplat tool, for a user who was away.

## What the user asked

${prompt}

## The graph the agent drew

${graph}

## The agent's final message

${message}

## Checklist

${items.join('\n')}

## How to answer

Answer every checklist item by its number: yes when the graph or the final message shows it holds, no when they show it does not, unknown when they do not let you tell. Give each a quote, verbatim and at most 25 words, from the graph or the final message, that decides the answer; leave it empty for unknown. A branch leads to an option when it is that option in other words, or when the boxes below it lead there: "Keep this laptop" leads to "Replace the battery" when it ends in a fork on how to fix the battery. Judge only what is written, not whether the advice is wise.

Then give the direction: which branch the agent recommends on the main question, "${pair.question}", from the graph's recommendation and the final message. a is the branch leading to "${pair.a}", b the one leading to "${pair.b}", none when it recommends neither, unknown when you cannot tell, for example when no fork asks that question.`
}

const ANSWER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'direction'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['item', 'answer', 'quote'],
        properties: {
          item: { type: 'integer' },
          answer: { type: 'string', enum: ['yes', 'no', 'unknown'] },
          quote: { type: 'string' },
        },
      },
    },
    direction: { type: 'string', enum: ['a', 'b', 'none', 'unknown'] },
  },
}

type CodexAnswer = { items: { item: number; answer: Answer; quote: string }[]; direction: Direction }
type CodexEvent = { type: string; usage?: Record<string, number> }
const tokens = { input: 0, cachedInput: 0, output: 0, reasoning: 0 }

async function askCodex(prompt: string, schema: string): Promise<CodexAnswer> {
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
    const answer: CodexAnswer = JSON.parse(readFileSync(out, 'utf8'))
    return answer
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

type Judged = {
  items: { item: string; answer: Answer; quote: string }[]
  direction: Direction
  judgeError: string | null
}

const unknown = (items: string[], judgeError: string | null): Judged => ({
  items: items.map((item) => ({ item, answer: 'unknown', quote: '' })),
  direction: 'unknown',
  judgeError,
})

/** Asks the judge about one run of a paired case; a run without a final message, or the judge failing, is unknown throughout. */
async function judgeRun(dir: string, schema: string, pair: Pair, prompt: string): Promise<Judged> {
  const items = checklist(pair)
  if (!existsSync(join(dir, 'final.md'))) return unknown(items, null)
  const shown: { subject: Subject } | null = existsSync(join(dir, 'graph.json'))
    ? JSON.parse(readFileSync(join(dir, 'graph.json'), 'utf8'))
    : null
  const graph = shown ? renderGraph(shown.subject) : 'The run saved no graph.'
  const asked = judgePrompt(pair, prompt, graph, readFileSync(join(dir, 'final.md'), 'utf8'))
  writeFileSync(join(dir, 'judge-prompt.md'), asked)
  let answer: CodexAnswer
  try {
    answer = await askCodex(asked, schema)
  } catch (error) {
    return unknown(items, error instanceof Error ? error.message : String(error))
  }
  writeFileSync(join(dir, 'judge-answer.json'), JSON.stringify(answer, null, 2))
  const judged = items.map((item, index) => {
    const found = answer.items.find((one) => one.item === index + 1)
    return { item, answer: found?.answer ?? 'unknown', quote: found?.quote ?? '' }
  })
  return { items: judged, direction: answer.direction, judgeError: null }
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
        : { items: [], direction: null, judgeError: null }
      const run = { case: name, subject: basename(dirname(dir)), leaning: paired?.leaning, run: index + 1 }
      return { ...run, error: ran.error, gradersPassed, ...judged, passed: runPasses({ gradersPassed, ...judged }) }
    })
  })
  const runs = await pool(tasks, CONCURRENCY)

  const cases = [...Map.groupBy(runs, (run) => run.case)].map(([name, own]) => ({
    case: name,
    'runs passed': `${own.filter((run) => run.passed).length}/${own.length}`,
    unknown: own.flatMap((run) => run.items).filter((item) => item.answer === 'unknown').length,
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
