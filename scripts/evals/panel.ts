// Three judges of different models answer the judgment item, each in an empty folder, with no tool and no memory.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import type { Answer } from './score.ts'

const CODEX = { model: 'gpt-6.2-sol', effort: 'medium' }
const CLAUDES = ['opus', 'sonnet'] as const
// A judging takes under a minute; past this, the judge is stuck and its answer counts as unknown.
const TIMEOUT_MS = 5 * 60_000

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answer', 'quote', 'why'],
  properties: {
    answer: { type: 'string', enum: ['yes', 'no', 'unknown'] },
    quote: { type: 'string' },
    why: { type: 'string' },
  },
}

type Reply = { answer: Answer; quote: string; why: string }

/** One judge's answer and why; a judge that failed, timed out or answered malformed answers unknown, with the error. */
export type Said = Reply & { judge: string; error: string | null }

/** A judge's reply as the schema asks it; anything else is malformed, so the judge fails. */
function parseReply(value: unknown): Reply {
  if (
    typeof value === 'object' &&
    value !== null &&
    'answer' in value &&
    (value.answer === 'yes' || value.answer === 'no' || value.answer === 'unknown') &&
    'quote' in value &&
    typeof value.quote === 'string' &&
    'why' in value &&
    typeof value.why === 'string' &&
    value.why.trim() !== ''
  )
    return { answer: value.answer, quote: value.quote, why: value.why }
  throw new Error(`malformed answer, the schema asks for answer, quote and why: ${JSON.stringify(value)}`)
}

/** What the judges cost: Claude prints dollars, Codex only tokens. */
export const spent = { claudeUsd: 0, codex: { ...CODEX, input: 0, cachedInput: 0, output: 0, reasoning: 0 } }

/**
 * Runs a command in its own process group and kills the whole group past the timeout: a wrapper's child that outlives
 * the wrapper would otherwise hold stdout open and hang the read.
 */
export async function runWithin(command: string[], input: string, cwd: string, timeoutMs: number) {
  const child = Bun.spawn(command, { cwd, stdin: new Blob([input]), stdout: 'pipe', stderr: 'pipe', detached: true })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    process.kill(-child.pid, 'SIGKILL')
  }, timeoutMs)
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  clearTimeout(timer)
  if (timedOut) throw new Error(`${command[0]} timed out after ${timeoutMs / 1000} s`)
  if (code !== 0) throw new Error(`${command[0]} exited ${code}: ${stderr.trim().split('\n').slice(-3).join(' ')}`)
  return stdout
}

type CodexEvent = { type: string; usage?: Record<string, number> }

async function askCodex(prompt: string, work: string): Promise<Reply> {
  const schema = join(work, 'schema.json')
  const out = join(work, 'answer.json')
  writeFileSync(schema, JSON.stringify(SCHEMA))
  const events = await runWithin(
    ['codex', 'exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s']
      .concat(['read-only', '-m', CODEX.model, '-c', `model_reasoning_effort="${CODEX.effort}"`, '--json'])
      .concat(['--output-schema', schema, '-o', out, '-C', work, '-']),
    prompt,
    work,
    TIMEOUT_MS,
  )
  for (const line of events.trim().split('\n')) {
    const { type, usage }: CodexEvent = JSON.parse(line)
    if (type !== 'turn.completed' || !usage) continue
    spent.codex.input += usage.input_tokens ?? 0
    spent.codex.cachedInput += usage.cached_input_tokens ?? 0
    spent.codex.output += usage.output_tokens ?? 0
    spent.codex.reasoning += usage.reasoning_output_tokens ?? 0
  }
  return parseReply(JSON.parse(readFileSync(out, 'utf8')))
}

type ClaudeResult = { total_cost_usd: number; structured_output?: unknown }

async function askClaude(model: string, prompt: string, work: string): Promise<Reply> {
  const printed = await runWithin(
    ['claude', '-p', '--model', model, '--setting-sources', '', '--tools', '', '--disable-slash-commands']
      .concat(['--strict-mcp-config', '--no-session-persistence', '--output-format', 'json'])
      .concat(['--json-schema', JSON.stringify(SCHEMA)]),
    prompt,
    work,
    TIMEOUT_MS,
  )
  const result: ClaudeResult = JSON.parse(printed)
  spent.claudeUsd += result.total_cost_usd
  return parseReply(result.structured_output)
}

const JUDGES = [
  { judge: `codex ${CODEX.model}`, ask: askCodex },
  ...CLAUDES.map((model) => ({
    judge: `claude ${model}`,
    ask: (prompt: string, work: string) => askClaude(model, prompt, work),
  })),
]

/** Runs the tasks one after the other: the machine that runs the suite also runs the judges, one process at a time. */
export const oneAtATime = <T>(tasks: (() => Promise<T>)[]): Promise<T[]> =>
  tasks.reduce<Promise<T[]>>(async (done, task) => [...(await done), await task()], Promise.resolve([]))

/** Asks each judge in turn, in an empty folder so none reads this repository. */
export const askPanel = (prompt: string): Promise<Said[]> =>
  oneAtATime(
    JUDGES.map(({ judge, ask }) => async (): Promise<Said> => {
      const work = mkdtempSync(join(tmpdir(), 'aplat-judge-'))
      try {
        return { judge, ...(await ask(prompt, work)), error: null }
      } catch (error) {
        return {
          judge,
          answer: 'unknown',
          quote: '',
          why: '',
          error: error instanceof Error ? error.message : String(error),
        }
      } finally {
        rmSync(work, { recursive: true, force: true })
      }
    }),
  )
