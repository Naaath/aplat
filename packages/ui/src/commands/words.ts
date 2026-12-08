// Every word the gestures say, in one place, in the glossary's words: changing the page's language is this file.
import type { Item, Ranked } from '@aplat/engine'

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export const SAID = {
  everythingDecided: (only: string | undefined, outcomes: number) =>
    `Everything is decided: ${only ?? `${plural(outcomes, 'outcome')} still possible`}.`,
  decided: (fork: string, label: string, fell: number, verdict: string) =>
    `Decided “${fork}”: ${label}. ${plural(fell, 'outcome')} rejected.${verdict ? ` ${verdict}` : ''}`,
  notDecided: (fork: string) => `Not decided: “${fork}” stays as it was.`,
  reopened: (fork: string, back: number) => `Reopened “${fork}”. ${plural(back, 'outcome')} back in play.`,
  notReopened: (fork: string) => `Not reopened: “${fork}” stays decided.`,
  swapped: (text: string, kind: Item['kind']) => `“${text}” is now a ${kind}.`,
  notSwapped: (text: string, kind: Item['kind']) => `Not changed: “${text}” stays a ${kind}.`,
  written: (text: string) => `Now reads “${text}”.`,
  tidied: (moved: number) => `Tidied: ${moved === 1 ? '1 box' : `${moved} boxes`} moved. Undo puts them back.`,
  connected: (label: string, to: string) => `“${label}” now leads to “${to}”.`,
  notConnected: (label: string, loop: boolean) =>
    `Not connected: “${label}” leads where it led${loop ? ', since the new path would loop back' : ''}.`,
  attached: (text: string, on: string) => `“${text}” is now on “${on}”.`,
  notAttached: (text: string) => `Not moved: “${text}” stays where it was.`,
  boxes: (n: number) => `${n} boxes`,
  deleted: (what: string) => `Deleted ${what}. Undo brings it back.`,
  notDeleted: (what: string) => `Not deleted: ${what} stays.`,
  notChanged: (text: string) => `Not changed: “${text}” stays as it was.`,
  keptBranch: (label: string, fork: string) => `Kept only “${label}” of “${fork}”. Undo brings the fork back.`,
  nowOutcome: (text: string) => `“${text}” is now an outcome.`,
  nowFork: (text: string) => `“${text}” is now a fork: write its question, Enter to keep it.`,
  premortemFirst: 'Irreversible: write the pre-mortem first, then decide.',
  accepted: (n: number, left: number) =>
    `${plural(n, 'recommendation')} accepted${left > 0 ? ` · ${left} irreversible to decide yourself` : ''}`,
  linkFrom: 'A link starts from a fork, a note or a danger.',
  noFreeBranch: 'Both branches lead somewhere: drag the branch itself to point it elsewhere.',
  created: (kind: Item['kind']) => `New ${kind}: write its text, Enter to keep it.`,
  notWritten: (text: string) => `Not changed: “${text}” stays as it was.`,
}

export const quote = (text: string) => `“${text}”`

/** A gesture as the user made it, named for what the owner never confirmed and for what an undo takes back. */
export const GESTURE = {
  undo: 'Undo',
  redo: 'Redo',
  branch: (index: number) => `branch ${index + 1}`,
  decide: (label: string, fork: string) => `Decide ${label} on ${fork}`,
  reopen: (fork: string) => `Reopen ${fork}`,
  done: 'Done: send this round to the agent',
  box: 'a box',
  swap: (box: string, kind: 'note' | 'danger') => `Make ${box} a ${kind}`,
  move: (box: string) => `Move ${box}`,
  other: 'A change to the subject',
}

/** What an undo or a redo says. */
export const TAKEN = {
  nothing: (type: 'undo' | 'redo') => (type === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.'),
  done: (type: 'undo' | 'redo', gesture: string) => `${type === 'undo' ? 'Undone' : 'Redone'}: ${gesture}.`,
  refused: (type: 'undo' | 'redo', error: string) =>
    `Not ${type === 'undo' ? 'undone' : 'redone'}: aplat refused it (${error}).`,
  blocked: (type: 'undo' | 'redo', gone: boolean, box: string) =>
    `Not ${type === 'undo' ? 'undone' : 'redone'}: the agent ${gone ? 'deleted' : 'changed'} ${box} after it. ${type === 'undo' ? 'Undo again to take back' : 'Redo again to put back'} the one before.`,
}

/** The context menu's items, and how it writes a command's keys. */
export const MENU = {
  title: 'Actions',
  decide: (label: string) => `Decide “${label}”`,
  reopen: 'Reopen',
  swap: (kind: 'note' | 'danger') => (kind === 'note' ? 'Make it a danger' : 'Make it a note'),
  zoomBox: 'Zoom to this box',
  newHere: (kind: string) => `New ${kind} here`,
  free: (kind: string) => `Free ${kind}`,
  recommend: (label: string) => `Recommend “${label}”`,
  irreversible: (now: boolean) => (now ? 'Mark reversible' : 'Mark irreversible'),
  hand: (toWorld: boolean) => (toWorld ? 'The world decides (a circle)' : 'I decide (a square)'),
  keep: (label: string) => `Keep only “${label}”`,
  toOutcome: 'Reduce to an outcome',
  toFork: 'Turn into a fork',
  detach: 'Detach',
  frameSelection: 'Frame the selection',
  accept: 'Accept the recommendations',
  canvas: 'Canvas',
  selection: (n: number) => `${n} boxes`,
  branch: (label: string) => `Branch “${label}”`,
  attach: (kind: 'note' | 'danger') => `Add a ${kind}`,
  edit: 'Edit the text',
  delete: 'Delete',
  fit: 'Show the whole subject',
  tidy: 'Tidy the canvas',
  undo: 'Undo',
  redo: 'Redo',
  keys: (keys: string, mac: boolean) => keys.replace('Mod', mac ? '⌘' : 'Ctrl'),
}

/**
 * Why a fork ranks where it does: highest pruning leverage (`rejects`) first, with reversible forks ahead of
 * irreversible ones on ties (ADR 0002).
 */
export function why({ irreversible, rejects }: Ranked, short = false): string {
  if (rejects === 0) return irreversible ? (short ? '' : 'irreversible') : 'first from the left'
  const outcomes = `outcome${rejects === 1 ? '' : 's'}`
  if (short) return `rejects ${rejects}+ ${outcomes}`
  return irreversible
    ? `rejects ${rejects} ${outcomes} whichever branch · irreversible`
    : `rejects ${rejects} ${outcomes} whichever branch`
}

/** What a box the user creates says until they write its text. */
export const NEW = {
  fork: 'New question?',
  outcome: '',
  note: '',
  danger: '',
  frame: 'Frame',
  /** A new fork's two outcomes, until the user writes them or points the branch elsewhere. */
  unwritten: 'To be written',
  yes: 'Yes',
  no: 'No',
}

/** The toolbar's tools, and what the hint line says of each. */
export const TOOLS = {
  label: 'Tools',
  select: 'Select',
  link: 'Link',
  fork: 'Fork',
  outcome: 'Outcome',
  note: 'Note',
  danger: 'Danger',
  frame: 'Frame',
}

const ON_A_BOX = ' (on a box to attach it)'

export const HINT = {
  select: 'Double-click: write · drag: move · right-click: actions · middle button or Space + drag: move around',
  link: 'Drag from one box to another to link them · Escape to cancel',
  place: (kind: Item['kind']) =>
    `Click the canvas to place ${kind === 'outcome' ? 'an' : 'a'} ${kind}${kind === 'note' || kind === 'danger' ? ON_A_BOX : ''} · Escape to cancel`,
}
