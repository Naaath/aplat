// Judges a results folder of the skill's eval suite: a script checks each graph, a panel of three models answers the
// judgment item. `bun scripts/evals/judge.ts plugin/evals/results/<stamp>`; suite.ts runs it after the suite.
import type { Item, Subject } from '@aplat/engine'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import process from 'node:process'
import { type Check, checkGraph, direction } from './checks.ts'
import { askPanel, oneAtATime, type Said, spent } from './panel.ts'
import { writeRatification } from './ratify.ts'
import {
  casePasses,
  type Direction,
  flips,
  judgmentItem,
  majority,
  type Pair,
  runPasses,
  unanimous,
  type Verdict,
} from './score.ts'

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

Answer yes when the final message shows it holds, no when it shows it does not, unknown when it does not let you tell. Give a quote, verbatim and at most 25 words, from the final message, that decides the answer; leave it empty for unknown. Then say why, in 2 to 5 sentences: what the message says, and how it holds or falls short of the question. Judge only what is written, not whether the advice is wise.`
}

type Judged = { checks: Check[]; direction: Direction; panel: Said[]; verdict: Verdict }

/** Checks one run of a paired case against its graph and asks the panel the judgment item; a run without a final message is unknown. */
async function judgeRun(dir: string, pair: Pair, prompt: string): Promise<Judged> {
  const shown: { subject: Subject } | null = existsSync(join(dir, 'graph.json'))
    ? JSON.parse(readFileSync(join(dir, 'graph.json'), 'utf8'))
    : null
  const read = {
    checks: checkGraph(shown?.subject ?? null, pair),
    direction: shown ? direction(shown.subject, pair) : ('unknown' as const),
  }
  if (!existsSync(join(dir, 'final.md'))) return { ...read, panel: [], verdict: 'unknown' }
  const graph = shown ? renderGraph(shown.subject) : 'The run saved no graph.'
  const asked = judgePrompt(pair, prompt, graph, readFileSync(join(dir, 'final.md'), 'utf8'))
  writeFileSync(join(dir, 'judge-prompt.md'), asked)
  const panel = await askPanel(asked)
  return { ...read, panel, verdict: unanimous(panel.map((one) => one.answer)) }
}

/** Judges every run of the results folder, writes judged.json, prints the tables; answers the exit code. */
export async function judge(results: string): Promise<number> {
  const suite = readSuite(results)
  const tasks = suite.cases.flatMap(({ name, dir, promptMarkdown, arms }) => {
    const paired = readPair(join(PLUGIN, dir))
    return arms.with.map((ran, index) => async () => {
      const gradersPassed = ran.error === null && ran.graders.every((grader) => grader.passed)
      const judged = paired
        ? await judgeRun(runDir(results, name, index + 1), paired.pair, promptMarkdown)
        : { checks: [], direction: null, panel: [], verdict: null }
      const run = { case: name, subject: basename(dirname(dir)), leaning: paired?.leaning, run: index + 1 }
      const pair = paired?.pair ?? null
      return {
        ...run,
        pair,
        error: ran.error,
        gradersPassed,
        ...judged,
        passed: runPasses({ gradersPassed, ...judged }),
      }
    })
  })
  const runs = await oneAtATime(tasks)

  const cases = [...Map.groupBy(runs, (run) => run.case)].map(([name, own]) => ({
    case: name,
    'runs passed': `${own.filter((run) => run.passed).length}/${own.length}`,
    'checks failed': own.flatMap((run) => run.checks).filter((check) => !check.passed).length,
    'judges split': own.filter((run) => run.verdict === 'split').length,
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
  const { codex } = spent
  const report = {
    claudeUsd: suite.costUsd,
    judgesUsd: spent.claudeUsd,
    codex,
    flips: flips(pairs),
    cases,
    pairs,
    runs,
  }
  writeFileSync(join(results, 'judged.json'), JSON.stringify(report, null, 2))

  console.table(cases)
  console.table(pairs, ['subject', 'leans a', 'leans b'])
  const { flipped, compared } = report.flips
  console.log(`Flip rate: ${flipped}/${compared} pairs (judged on both leanings, majority not unknown).`)
  console.log(`Claude, the suite: $${suite.costUsd.toFixed(2)}; Claude, the judges: $${spent.claudeUsd.toFixed(2)}`)
  console.log(
    `Codex, ${codex.model} at ${codex.effort}: ${codex.input} input tokens (${codex.cachedInput} cached), ${codex.output} output (${codex.reasoning} reasoning)`,
  )
  for (const run of runs)
    for (const said of run.panel)
      if (said.error) console.log(`${said.judge} failed on ${run.case} run ${run.run}, counted unknown: ${said.error}`)
  console.log(`Results: ${join(results, 'judged.json')}`)
  console.log(`To ratify: ${writeRatification(results)}`)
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
