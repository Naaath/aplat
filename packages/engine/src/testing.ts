// Test support: items as docs/format.md writes them, and a session that drives `evaluate` the way the owner does.
import { evaluate, type Evaluation } from './evaluate.ts'
import {
  FORMAT_VERSION,
  parseId,
  parsePath,
  type Actor,
  type Danger,
  type Entry,
  type Fork,
  type Id,
  type Item,
  type Note,
  type Op,
  type Ops,
  type Outcome,
  type Path,
} from './model.ts'
import { replay } from './patch.ts'

export function id(raw: string): Id {
  const parsed = parseId(raw)
  if (!parsed) throw new Error(`${raw} is not an item id`)
  return parsed
}

export function path(raw: string): Path {
  const parsed = parsePath(raw)
  if (!parsed) throw new Error(`${raw} is not a path`)
  return parsed
}

const target = (raw: string | null) => (raw === null ? null : id(raw))

export function fork(text: string, yes: string | null, no: string | null, fields: Partial<Fork> = {}): Fork {
  return {
    kind: 'fork',
    text,
    decidedBy: 'user',
    irreversible: false,
    premortem: null,
    opposite: null,
    tripwire: null,
    probe: null,
    recommended: null,
    chosen: null,
    branches: [
      { label: 'Yes', to: target(yes) },
      { label: 'No', to: target(no) },
    ],
    at: null,
    ...fields,
  }
}

export const outcome = (text: string): Outcome => ({ kind: 'outcome', text, at: null })
export const note = (on: string, text: string): Note => ({ kind: 'note', text, on: id(on), at: null })
export const danger = (on: string, text: string): Danger => ({ kind: 'danger', text, on: id(on), at: null })

export const create = (raw: string, item: Item): Op => ({ type: 'create', id: id(raw), item })

/** The filing example of docs/format.md: f1 to f2 or o3, f2 to o4 or o5, note n1 and danger d1 on f1. */
export const FILING: Op[] = [
  create('o3', outcome('Manual filing on the portal')),
  create('o4', outcome('API filing')),
  create('o5', outcome('Batch filing')),
  create('f2', fork('Does every funder have an API?', 'o4', 'o5')),
  create('f1', fork('Does the filing leave without a manual step?', 'f2', 'o3')),
  create('n1', note('f1', '3 schools out of 4 ask for it')),
  create('d1', danger('f1', 'A filing cannot be recalled')),
]

/** A subject and its log: each accepted request is stamped and appended, as the owner does. */
export function session(...requests: Op[][]) {
  const log: Entry[] = []
  const send = (actor: Actor, ops: Ops, base = log.length): Evaluation => {
    const answer = evaluate(replay(log), log, actor, { base, ops })
    if (answer.ok) log.push({ formatVersion: FORMAT_VERSION, v: log.length + 1, actor, base, ops, patch: answer.patch })
    return answer
  }
  requests.forEach((ops) => send('agent:a', ops))
  return {
    log,
    send,
    get subject() {
      return replay(log)
    },
  }
}
