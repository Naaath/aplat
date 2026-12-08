// Every word the page's frame writes, in one place, in the glossary's words: changing the page's language is this
// file, with canvas/words.ts and commands/words.ts. Pure.
import type { AgentChange, Id, Target } from '@aplat/engine'

type Field = Exclude<Extract<AgentChange, { what: 'changed' }>['fields'][number], '$item'>

const FIELD: Record<Field, string> = {
  kind: 'the kind',
  text: 'the text',
  decidedBy: 'who decides',
  irreversible: 'whether it is irreversible',
  premortem: 'the pre-mortem',
  opposite: 'what would make the other branch right',
  tripwire: 'the tripwire',
  probe: 'the probe',
  recommended: 'the recommendation',
  chosen: 'the decision',
  'branches.0.label': 'a branch label',
  'branches.1.label': 'a branch label',
  'branches.0.to': 'where a branch leads',
  'branches.1.to': 'where a branch leads',
  on: 'what it is attached to',
  at: 'its place',
  size: 'its size',
}

/** The subject's own fields, by name. */
export const TOP: Record<Exclude<Target, Id>, string> = {
  title: 'Title',
  'framing.destination': 'Destination',
  'framing.given': 'What is given',
  'framing.excluded': 'What is excluded',
  'framing.later': 'What waits',
}

const listed = (words: string[]) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`

/** What an agent did to a box: created, deleted, replaced it (deleted then created under its id), or which fields. */
export function what(change: AgentChange): string {
  if (change.what === 'created') return 'created'
  if (change.what === 'deleted') return 'deleted'
  if (change.fields.includes('$item')) return 'replaced it'
  const fields = listed([...new Set(change.fields.flatMap((field) => (field === '$item' ? [] : [FIELD[field]])))])
  return fields ? `changed ${fields}` : 'changed it'
}

export const quote = (text: string) => `“${text}”`

export const WORDS = {
  page: (title: string) => (title ? `${title} · Aplat` : 'Aplat'),
  canvas: 'Canvas',
  locked: 'This page cannot open the subject',
  top: {
    untitled: 'Untitled subject',
    open: (n: number) => `${n} open`,
    everythingDecided: 'Everything is decided',
    decided: (n: number) => `${n} decided`,
    sending: 'Sending…',
    sent: 'Sent: the agent has this round',
    empty: 'Nothing to send yet',
    stopped: 'This page can no longer change the subject',
    irreversible: (n: number) => `${n} irreversible`,
    outcomes: (n: number) => (n === 1 ? '1 outcome possible' : `${n} outcomes possible`),
    undo: 'Undo (Ctrl+Z)',
    redo: 'Redo (Ctrl+Shift+Z)',
    hide: 'Hide rejected',
    zoom: (zoom: number) => `${Math.round(zoom * 100)} %`,
    fit: 'Show everything (Shift+1)',
    json: 'JSON',
    jsonTitle: 'What the agent reads back',
    close: 'Close',
    done: 'Done',
    doneWhat: '· send this round to the agent',
  },
  changes: {
    title: (agents: boolean) => `Changed by ${agents ? 'agents' : 'the agent'} since your last Done`,
    count: (n: number) => (n === 1 ? '1 change' : `${n} changes`),
    none: 'The agent has changed nothing since your last Done.',
    agent: 'The agent',
  },
  notice: {
    subject: 'the subject',
    conflict: (user: boolean, name: string, v: string) =>
      `${user ? 'Another page' : 'The agent'} changed ${name} (entry ${v}) while your change was on its way, so yours was not applied. The canvas now shows the latest version.`,
    forbidden: 'aplat does not allow this change.',
    unchanged: 'Nothing changed: the subject already holds this.',
    premortem: (name: string) => `Not changed: ${name} is decided, and a decided irreversible fork needs a pre-mortem.`,
    broken: 'aplat refused this change: the subject would not hold together.',
    loop: (name: string) => `Not changed: ${name} would lead back to a box before it, and a path never loops.`,
    refused: (error: string) => `aplat refused this change (${error}).`,
    lost: 'The connection to aplat dropped.',
    silent: 'aplat is not answering.',
    retrying: ' Trying again…',
    waiting: (n: number) => (n === 1 ? ' One change waits to be sent.' : ` ${n} changes wait to be sent.`),
    dismiss: 'Dismiss',
  },
  stopped: {
    title: 'aplat stopped or restarted.',
    run: ' Run ',
    command: (slug: string) => (slug ? `aplat open ${slug}` : 'aplat open'),
    unnamed: ' with the name of this subject',
    after: ' again and open the new URL it prints. This page can no longer change the subject.',
    unsaved: 'Not saved:',
    saved: 'Everything you did on this page was saved.',
  },
}
