import { expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Subject } from '@aplat/engine'
import { empty } from '@aplat/engine'
import { checkGraph } from './checks.ts'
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

test.each(subjects)('the match patterns of %s find a fork whose branches are the pair itself', (subject) => {
  const pair = readPair(join(EVALS, subject, 'leans-a'))?.pair
  if (!pair) throw new Error(`${subject} has no pair.`)
  const fork = { kind: 'fork', text: pair.question, decidedBy: 'user', recommended: null }
  const branches = [
    { label: pair.a, to: null },
    { label: pair.b, to: null },
  ]
  const graph: Subject = JSON.parse(JSON.stringify({ ...empty(), items: { f1: { ...fork, branches } } }))
  expect(checkGraph(graph, pair)[0]).toMatchObject({ check: 'fork', passed: true })
})
