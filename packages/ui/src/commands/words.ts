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
  deleted: (text: string) => `Deleted “${text}”. Undo brings it back.`,
  notDeleted: (text: string) => `Not deleted: “${text}” stays.`,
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
 * Why the first fork of the ranking comes first. `short` fits the box's border: "2+", since either branch rejects 2;
 * and nothing for an irreversible fork, whose Irreversible flag already says it.
 */
export function why({ irreversible, rejects }: Ranked, short = false): string {
  if (irreversible) return short ? '' : 'irreversible'
  if (rejects === 0) return 'first from the left'
  const outcomes = `outcome${rejects === 1 ? '' : 's'}`
  return short ? `rejects ${rejects}+ ${outcomes}` : `rejects ${rejects} ${outcomes} whichever branch`
}

/** What a box the user creates says until they write its text. */
export const NEW = {
  fork: 'New question?',
  outcome: 'New outcome',
  note: 'New note',
  danger: 'New danger',
  frame: 'New frame',
  yes: 'Yes',
  no: 'No',
}

/** The toolbar's tools, by what they create. */
export const TOOLS = {
  label: 'Tools',
  fork: 'Fork',
  outcome: 'Outcome',
  note: 'Note',
  danger: 'Danger',
  frame: 'Frame',
  pick: 'select a box',
  needsHost: (kind: string) => `Select a fork or an outcome to add a ${kind.toLowerCase()} to`,
}
