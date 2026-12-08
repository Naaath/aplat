// The shapes that cross aplat's boundaries: the operations an agent sends, a request, a log line read from disk.
// Each schema is typed by the engine's own type, so a change on either side that the other lacks fails to compile.
import {
  FORMAT_VERSION,
  parseId,
  parsePath,
  type Actor,
  type Id,
  type Item,
  type Json,
  type Op,
  type Path,
  type Revert,
} from '@aplat/engine'
import { z } from 'zod'

const id: z.ZodType<Id, string> = z
  .string()
  .regex(/^[a-z]+[0-9]+$/, 'an item id is lowercase letters then digits, like f1 or fr12')
  .transform((raw, ctx) => parseId(raw) ?? (ctx.addIssue({ code: 'custom', message: 'not an item id' }), z.NEVER))

const path: z.ZodType<Path, string> = z
  .string()
  .transform(
    (raw, ctx) =>
      parsePath(raw) ??
      (ctx.addIssue({ code: 'custom', message: 'a path is title, framing.<field> or <id>.<field>' }), z.NEVER),
  )

/** How deep a value may nest: far more than any field holds, far less than what overflows Zod's recursion. */
const MAX_DEPTH = 32

/**
 * Where `value` nests deeper than `MAX_DEPTH`, as a dotted path, or `null`. Measured level by level, without
 * recursion, so no input overflows the stack: run it before Zod, whose parse of nested JSON recurses.
 */
export function tooDeep(value: unknown): string | null {
  let level: [string, unknown][] = [['', value]]
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > MAX_DEPTH) return level[0]?.[0] ?? ''
    level = level.flatMap(([at, inner]) =>
      typeof inner === 'object' && inner !== null
        ? Object.entries(inner).map(([key, nested]): [string, unknown] => [at === '' ? key : `${at}.${key}`, nested])
        : [],
    )
  }
  return null
}

/** The issue `tooDeep` found, as `malformed` lists it. */
export const deepIssue = (at: string) => ({ at, problem: `nests more than ${MAX_DEPTH} levels deep` })

const json: z.ZodType<Json> = z.json()
const branchIndex = z.literal([0, 1])
const point = z.strictObject({ x: z.number(), y: z.number() })
// An agent leaves positions out: the page places unplaced boxes (docs/format.md, "The snapshot").
const at = point.nullable().default(null)
const target = id.nullable()

const branch = z.strictObject({ label: z.string(), to: target })

const fork = z.strictObject({
  kind: z.literal('fork'),
  text: z.string(),
  decidedBy: z.enum(['user', 'world']),
  irreversible: z.boolean(),
  premortem: z.string().nullable(),
  opposite: z.string().nullable().default(null),
  tripwire: z.string().nullable().default(null),
  probe: z.string().nullable().default(null),
  recommended: branchIndex.nullable(),
  chosen: branchIndex.nullable(),
  branches: z.tuple([branch, branch]),
  at,
})
const outcome = z.strictObject({ kind: z.literal('outcome'), text: z.string(), at })
const note = z.strictObject({ kind: z.literal('note'), text: z.string(), on: target, at })
const danger = z.strictObject({
  kind: z.literal('danger'),
  text: z.string(),
  on: target,
  at,
})
const frame = z.strictObject({
  kind: z.literal('frame'),
  text: z.string(),
  at,
  size: z.strictObject({ w: z.number(), h: z.number() }).nullable().default(null),
})
const item: z.ZodType<Item> = z.discriminatedUnion('kind', [fork, outcome, note, danger, frame])

const v = z.number().int().positive()

const op: z.ZodType<Op | Revert> = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('create'), id, item }),
  z.strictObject({ type: z.literal('delete'), id }),
  z.strictObject({ type: z.literal('set'), path, value: json }),
  z.strictObject({ type: z.literal('connect'), fork: id, branch: branchIndex, to: target }),
  z.strictObject({ type: z.literal('decide'), fork: id, branch: branchIndex }),
  z.strictObject({ type: z.literal('reopen'), fork: id }),
  z.strictObject({ type: z.literal('done') }),
  z.strictObject({ type: z.literal('undo'), v }),
  z.strictObject({ type: z.literal('redo'), v }),
])

const isRevert = (one: Op | Revert): one is Revert => one.type === 'undo' || one.type === 'redo'
const isOp = (one: Op | Revert): one is Op => !isRevert(one)

/** What `aplat apply` reads: a JSON array of operations, or one `undo` or `redo` alone. */
export const Ops = z
  .array(op)
  .min(1, 'send at least one operation')
  .transform((ops, ctx): Op[] | [Revert] => {
    const [first] = ops
    if (ops.length === 1 && first && isRevert(first)) return [first]
    if (ops.every(isOp)) return ops
    ctx.addIssue({
      code: 'custom',
      path: [ops.findIndex(isRevert)],
      message: 'an undo or a redo is alone in its request',
    })
    return z.NEVER
  })

/** An agent's session name, as `agent:<session>` carries it. */
export const SESSION = /^[\w.-]{1,128}$/

const version = z.number().int().nonnegative()

/** A request as the page sends it to `POST /ops`: docs/format.md, "Requests and operations". */
export const RequestBody = z.strictObject({ key: z.string().min(1).max(200), base: version, head: version, ops: Ops })
export type RequestBody = z.output<typeof RequestBody>

const actor: z.ZodType<Actor, string> = z
  .string()
  .regex(/^(user|agent:.+)$/)
  .transform((raw): Actor => (raw === 'user' ? 'user' : `agent:${raw.slice('agent:'.length)}`))

const change = z.strictObject({ path, from: json, to: json })

/** One line of `<slug>/log.jsonl`: docs/format.md, "The log". */
export const Stored = z.strictObject({
  formatVersion: z.literal(FORMAT_VERSION),
  v,
  at: z.iso.datetime(),
  actor,
  key: z.string(),
  hash: z.string(),
  base: version,
  ops: Ops,
  patch: z.array(change),
  kept: z.array(path),
})
export type Stored = z.output<typeof Stored>

/** A zod error as a list an agent can act on: where in its input, and what is wrong there. */
export function issuesOf(error: z.ZodError): { at: string; problem: string }[] {
  return error.issues.map((issue) => ({ at: issue.path.join('.'), problem: issue.message }))
}
