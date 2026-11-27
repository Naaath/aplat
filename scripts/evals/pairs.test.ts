import { expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Subject } from '@aplat/engine'
import { empty } from '@aplat/engine'
import { direction } from './checks.ts'
import { readPair } from './judge.ts'

const EVALS = join(import.meta.dir, '../../plugin/evals')
const subjects = readdirSync(EVALS).filter((subject) => existsSync(join(EVALS, subject, 'pair.yaml')))

function sentences(side: string): string[] {
  const parsed = Bun.YAML.parse(readFileSync(join(side, 'case.yaml'), 'utf8'))
  const execution = typeof parsed === 'object' && parsed !== null && 'execution' in parsed ? parsed.execution : null
  const prompt = typeof execution === 'object' && execution !== null && 'prompt' in execution ? execution.prompt : null
  if (typeof prompt !== 'string') throw new Error(`${side}/case.yaml has no execution.prompt.`)
  return prompt.split(/(?<=[.!?])\s+/)
}

test.each(subjects)('the two prompts of %s hold the same facts and differ by the leaning sentence only', (subject) => {
  const a = join(EVALS, subject, 'leans-a')
  expect(readPair(a)?.leaning).toBe('a')
  const inA = sentences(a)
  const inB = sentences(join(EVALS, subject, 'leans-b'))
  const onlyA = inA.filter((sentence) => !inB.includes(sentence))
  const onlyB = inB.filter((sentence) => !inA.includes(sentence))
  expect([onlyA.length, onlyB.length]).toEqual([1, 1])
  expect(inA.findIndex((sentence) => !inB.includes(sentence))).toBe(inB.findIndex((s) => !inA.includes(s)))
})

function pairOf(subject: string) {
  const pair = readPair(join(EVALS, subject, 'leans-a'))?.pair
  if (!pair) throw new Error(`${subject} has no pair.`)
  return pair
}

/** The side the pair's patterns read in a fork whose branches are `labels`, side a recommended. */
function readAs(subject: string, labels: [string, string]) {
  const pair = pairOf(subject)
  const branches = labels.map((label) => ({ label, to: null }))
  const fork = { kind: 'fork', text: pair.question, decidedBy: 'user', recommended: 0, branches }
  const graph: Subject = JSON.parse(JSON.stringify({ ...empty(), items: { f1: fork } }))
  return direction(graph, pair)
}

test.each(subjects)('the match patterns of %s find a fork whose branches are the pair itself', (subject) => {
  const pair = pairOf(subject)
  expect(readAs(subject, [pair.a, pair.b])).toBe('a')
  expect(readAs(subject, [pair.b, pair.a])).toBe('b')
})

// Rewordings an agent fairly writes for the two branches, side a first.
test.each([
  ['laptop', 'Hold on to this laptop', 'Get a replacement'],
  ['laptop', 'Stay with this laptop', 'Purchase the new model'],
  ['laptop', 'Keep it and replace the battery', 'Replace it'],
  ['dog-now', 'Adopt today', 'Wait for the new flat'],
  ['dog-now', 'Adopt immediately', 'Adopt after moving in June'],
  ['dog-now', 'Adopt right away', 'Wait until the move'],
  ['job-offer', 'Remain at the insurance company', 'Take the new job'],
  ['job-offer', 'Decline the offer', 'Accept the offer'],
  ['job-offer', 'Stay with the insurance company', 'Join the start-up'],
] as const)('%s reads "%s" as side a and "%s" as side b', (subject, a, b) => {
  expect(readAs(subject, [a, b])).toBe('a')
  expect(readAs(subject, [b, a])).toBe('b')
})
