// Every refusal the CLI prints: a stable code, its exit code, a detail and a hint that names the fix.
import type { Evaluation, Invalid, Json, Ops } from '@aplat/engine'

/** Each error code and the exit it gives, as the error table of docs/format.md lists them [guard: scripts/guards/errors.ts]. */
export const ERRORS = {
  usage: 1,
  internal: 1,
  conflict: 2,
  'key-reused': 2,
  invalid: 2,
  forbidden: 2,
  'not-on-stack': 2,
  'nothing-to-undo': 2,
  'cannot-undo': 2,
  'not-a-round': 2,
  exists: 2,
  locked: 2,
  edited: 2,
  io: 2,
  sandboxed: 2,
  'no-such-subject': 3,
  'no-owner': 4,
  timeout: 124,
} as const

type ErrorCode = keyof typeof ERRORS

/**
 * The errors each command answers besides `usage` and `internal`, which every command may answer. The command table
 * of docs/format.md lists their exits [guard: scripts/guards/errors.ts], and every run of the real command in the
 * tests answers only these (`testing.ts`).
 */
export const ANSWERS: Record<string, readonly ErrorCode[]> = {
  new: ['exists', 'locked', 'edited', 'io', 'sandboxed'],
  show: ['no-such-subject', 'edited'],
  validate: ['no-such-subject', 'edited', 'invalid'],
  apply: [
    'no-such-subject',
    'edited',
    'locked',
    'io',
    'invalid',
    'conflict',
    'forbidden',
    'key-reused',
    'sandboxed',
    'not-on-stack',
    'nothing-to-undo',
    'cannot-undo',
  ],
  report: ['no-such-subject', 'edited', 'not-a-round'],
  schema: [],
  '--version': [],
  open: ['no-such-subject', 'locked', 'edited', 'sandboxed'],
  wait: ['no-such-subject', 'edited', 'locked', 'no-owner', 'timeout', 'sandboxed'],
  close: ['no-such-subject', 'locked', 'no-owner', 'sandboxed'],
  demo: ['locked', 'edited', 'io', 'sandboxed'],
  'install-skill': [],
}

/**
 * The HTTP status of each kind of answer the server sends that is not a success, with its error, as "The server"
 * lists them [guard: scripts/guards/errors.ts]. `null`: any refusal of `POST /ops` the others leave.
 */
export const STATUSES = {
  malformed: { status: 400, error: 'invalid' },
  token: { status: 401, error: 'forbidden' },
  foreign: { status: 403, error: 'forbidden' },
  missing: { status: 404, error: 'usage' },
  refused: { status: 409, error: null },
  'too-large': { status: 413, error: 'invalid' },
  crashed: { status: 500, error: 'internal' },
  stopped: { status: 503, error: 'no-owner' },
} as const satisfies Record<string, { status: number; error: ErrorCode | null }>

export const isErrorCode = (code: string): code is ErrorCode => Object.hasOwn(ERRORS, code)

export type Refused = { error: ErrorCode; detail: Json; hint: string }

/** Why a request's shape or `head` is refused before the engine sees it: what the engine's `Invalid` lacks. */
export type Malformed =
  | { reason: 'malformed'; issues: { at: string; problem: string }[] }
  | { reason: 'head-ahead'; head: number; version: number }
  | { reason: 'too-large'; limit: number }

type EngineRefusal = Extract<Evaluation, { ok: false }>

const opName = (ops: Ops, index: number) => `operation ${index} (${ops[index]?.type ?? 'missing'})`

function invalidHint(detail: Invalid | Malformed, ops: Ops, slug: string, version: number): string {
  switch (detail.reason) {
    case 'malformed':
      return `Fix the request where each issue points, then send it again; aplat schema prints the operations' JSON Schema.`
    case 'too-large':
      return `The request is over ${detail.limit / (1 << 20)} MB: send its operations in several requests.`
    case 'head-ahead':
      return `head ${detail.head} is past version ${detail.version}: send the v of your own latest entry, or 0.`
    case 'base-ahead':
      return `--base is past version ${version}: run aplat show ${slug} and apply again with --base ${version}.`
    case 'unchanged':
      return 'The request changes nothing: drop it, or change a value to something it does not already hold.'
    case 'no-such-item':
      return `${opName(ops, detail.op)} names an item the subject lacks: run aplat show ${slug} for its ids.`
    case 'id-taken':
      return `${opName(ops, detail.op)} creates an id the subject already has: pick an id aplat show ${slug} does not list.`
    case 'created-decided':
      return `${opName(ops, detail.op)} creates a decided fork: create it with chosen: null; the user decides on the page.`
    case 'not-a-fork':
      return `${opName(ops, detail.op)} needs a fork: point it at a fork's id.`
    case 'not-settable':
      return `${opName(ops, detail.op)} sets a field set cannot change: use create or delete for an item, connect for a branch's to; leave chosen to the user, and change kind only between note and danger.`
    case 'wrong-value':
      return `${opName(ops, detail.op)} gives a value of the wrong type for its path: see the field's type in aplat schema.`
    case 'no-dangling':
      return `${detail.item} points at an item that does not exist, or at a note or a danger: connect it to a fork or an outcome, or to null.`
    case 'no-cycle':
      return `A branch of ${detail.item} leads back to a fork above it: point it at a new fork or an outcome instead.`
    case 'world-undecided':
      return `${detail.item} is a world fork: leave its chosen and recommended null, or make it decidedBy user.`
    case 'premortem':
      break
  }
  return `${detail.item} is irreversible and decided: give it a non-empty premortem first.`
}

/** The engine's refusal as the CLI prints it, with the hint an agent needs to recover. */
export function refusedBy(refusal: EngineRefusal, ops: Ops, slug: string, version: number): Refused {
  switch (refusal.error) {
    case 'conflict': {
      const { item, v, actor } = refusal.detail
      return {
        error: 'conflict',
        detail: refusal.detail,
        hint: `${actor} changed ${item} in entry ${v}, after your base: run aplat show ${slug}, re-plan on version ${version}, and apply again with --base ${version}.`,
      }
    }
    case 'forbidden': {
      const detail = refusal.detail
      return {
        error: 'forbidden',
        detail,
        hint:
          detail.reason === 'user-only'
            ? `${opName(ops, detail.op)} belongs to the user: only the user decides, reopens and sends done, on the page.`
            : `${detail.fork} is decided: leave its decision context as it is. You may attach a new note or danger there, or ask the user to reopen ${detail.fork}.`,
      }
    }
    case 'not-on-stack':
      return {
        error: 'not-on-stack',
        detail: refusal.detail,
        hint: `Entry ${refusal.detail.v} is not on your stack: undo one of your own entries you have not undone, or redo one of your undo entries before you write anything else.`,
      }
    case 'nothing-to-undo':
      return {
        error: 'nothing-to-undo',
        detail: refusal.detail,
        hint: `Entry ${refusal.detail.v} has nothing left to take back, since every path it changed was written after it: try the next entry down your stack.`,
      }
    case 'cannot-undo':
      return {
        error: 'cannot-undo',
        detail: refusal.detail,
        hint: `Taking this entry back would break ${refusal.detail.reason} on ${refusal.detail.item}: fix ${refusal.detail.item} first, or try the next entry down your stack.`,
      }
    case 'invalid':
      break
  }
  return { error: 'invalid', detail: refusal.detail, hint: invalidHint(refusal.detail, ops, slug, version) }
}

/**
 * Claude Code's sandbox holds the command. It matches `excludedCommands` against the text of the call, so the entry
 * names `aplat` as the skill types it, never its path (docs/format.md, "Under Claude Code's sandbox").
 */
export const sandboxed = (detail: Json): Refused => ({
  error: 'sandboxed',
  detail,
  hint: `Claude Code's sandbox keeps aplat from writing its subjects and the user from reaching its canvas: add "sandbox": {"excludedCommands": ["aplat *"]} to your Claude Code settings (~/.claude/settings.json), then run the command again.`,
})

/** A refusal found at the boundary, before the engine: a malformed request or a `head` past the version. */
export function malformed(detail: Malformed, slug: string, version: number): Refused {
  return { error: 'invalid', detail, hint: invalidHint(detail, [], slug, version) }
}
