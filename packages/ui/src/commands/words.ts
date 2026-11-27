// Every word the gestures say, in one place, in the glossary's words: changing the page's language is this file.
import type { Item } from '@aplat/engine'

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
}
