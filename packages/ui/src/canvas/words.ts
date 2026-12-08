// Every word the canvas writes or reads out, in one place, in the glossary's words (English and French).
import type { Actor, Item, Ranked, Warning } from '@aplat/engine'
import { plural, why } from '../commands/words.ts'
import { locale, localized } from '../sync/locale.ts'

/** How each branch state is read out: what the user picked, what that rejected, what the agent recommends. */
export const ADVICE = localized(
  {
    chosen: 'decided',
    rejected: 'rejected by the decision',
    recommended: 'recommended by the agent',
    open: '',
    world: 'the world decides: both branches stay in play',
  },
  {
    chosen: 'décidée',
    rejected: 'rejetée par la décision',
    recommended: 'recommandée par l’agent',
    open: '',
    world: 'le monde décide : les deux branches restent en jeu',
  },
)

const KIND_EN: Record<Item['kind'], string> = {
  fork: 'Fork',
  outcome: 'Outcome',
  note: 'Note',
  danger: 'Danger',
  frame: 'Frame',
}

const KIND_FR: Record<Item['kind'], string> = {
  fork: 'Fourche',
  outcome: 'Issue',
  note: 'Note',
  danger: 'Danger',
  frame: 'Cadre',
}

/** Each warning in plain words; `branch` names the branch it flags, if any. */
const SAY_EN: Record<Warning['warning'], (branch: string) => string> = {
  'same-target': () => 'Both branches lead to the same box: deciding changes nothing',
  'empty-port': (branch) => `${branch} leads nowhere yet`,
  'empty-label': (branch) => `No label on ${branch}`,
  'duplicate-labels': () => 'Both branches carry the same label',
  'unreachable-outcome': () => 'No branch leads here',
  'recommended-without-note': (branch) => `The agent recommends ${branch} with no note to back it`,
  'recommended-without-danger': (branch) => `${branch} leads to a box with no danger`,
  'irreversible-without-danger': () => 'Irreversible, with no danger attached',
}

const SAY_FR: Record<Warning['warning'], (branch: string) => string> = {
  'same-target': () => 'Les deux branches mènent à la même boîte : décider ne change rien',
  'empty-port': (branch) => `${branch} ne mène nulle part encore`,
  'empty-label': (branch) => `Aucun libellé sur ${branch}`,
  'duplicate-labels': () => 'Les deux branches portent le même libellé',
  'unreachable-outcome': () => 'Aucune branche ne mène ici',
  'recommended-without-note': (branch) => `L’agent recommande ${branch} sans note pour l’étayer`,
  'recommended-without-danger': (branch) => `${branch} mène à une boîte sans danger`,
  'irreversible-without-danger': () => 'Irréversible, sans danger rattaché',
}

/** A warning in plain words, naming its branch by its label, or by its place when the label is empty or both share it. */
export function say({ warning, branch }: Warning, item: Item): string {
  const fr = locale() === 'fr'
  const labels = item.kind === 'fork' ? item.branches.map((one) => one.label.trim()) : []
  const label = branch === null ? '' : (labels[branch] ?? '')
  const fallback = fr ? `Branche ${branch === 1 ? 2 : 1}` : `Branch ${branch === 1 ? 2 : 1}`
  return (fr ? SAY_FR : SAY_EN)[warning](label && labels[0] !== labels[1] ? `“${label}”` : fallback)
}

/** Who created an item, as its box says it: one name for every agent. */
const who = (actor: Actor) => {
  const fr = locale() === 'fr'
  return actor === 'user' ? (fr ? 'vous' : 'you') : fr ? 'l’agent' : 'the agent'
}

export const counted = (warnings: readonly Warning[]) =>
  plural(warnings.length, locale() === 'fr' ? 'alerte' : 'warning')

/** A box's kind, in words. */
export const kindOf = (item: Item) => {
  const fr = locale() === 'fr'
  if (item.kind === 'fork' && item.decidedBy === 'world') return fr ? 'Fourche du monde' : 'World fork'
  return (fr ? KIND_FR : KIND_EN)[item.kind]
}

/** A box as the page names it: its kind, then its text. */
export const boxName = (item: Item) => `${kindOf(item)}: ${item.text}`

const SIDE_EN = { left: 'to the left', right: 'to the right', top: 'above', bottom: 'below' } as const
const SIDE_FR = { left: 'à gauche', right: 'à droite', top: 'au-dessus', bottom: 'en dessous' } as const

const SAME_EN = 'Both branches lead to the same thing'
const SAME_FR = 'Les deux branches mènent au même résultat'

const EN = {
  edit: (text: string) => (text ? `Text of “${text}”` : 'Text of the new box'),
  offscreen: {
    arrow: { left: '←', right: '→', top: '↑', bottom: '↓' },
    count: (n: number) => (n === 1 ? '1 box' : `${n} boxes`),
    fresh: (n: number) => `, ${n} new`,
    label: (side: keyof typeof SIDE_EN, count: number, fresh: number) =>
      `${count === 1 ? '1 box' : `${count} boxes`} ${SIDE_EN[side]}${fresh > 0 ? `, ${fresh} new` : ''}: show the nearest`,
  },
  destination: {
    kind: 'Destination',
    named: (text: string) => `Destination: ${text}`,
    title: 'What the subject aims at: every path is measured against it. Click to change it.',
  },
  counts: (notes: number, dangers: number) =>
    [notes && plural(notes, 'note'), dangers && plural(dangers, 'danger')].filter(Boolean).join(', '),
  canvas: 'Canvas',
  laying: 'The agent is laying out this subject.',
  box: {
    by: (actor: Actor) => `by ${who(actor)}`,
    decided: (label: string) => `decided: ${label}`,
    irreversible: 'irreversible',
    rank: (rank: number) => `rank ${rank}`,
    next: (ranked: Ranked) => `next: ${why(ranked)}`,
    changesNothing: `changes nothing: ${SAME_EN.toLowerCase()}`,
    rejected: 'rejected',
    fresh: 'new since your last Done',
  },
  fork: {
    new: 'New',
    irreversible: 'Irreversible',
    reopen: 'Reopen',
    reopenFork: (fork: string) => `Reopen “${fork}”`,
    next: 'Next',
    nextLead: 'Next: ',
    nextWhy: (ranked: Ranked) => `Next: ${why(ranked)}`,
    changesNothing: 'Changes nothing',
    same: SAME_EN,
  },
  branch: {
    empty: (label: string) => `${label} · + outcome`,
    fill: (label: string, fork: string) => `“${label}” on “${fork}” leads nowhere: add its outcome`,
    chosen: (label: string) => `✓ ${label}`,
    world: (label: string) => `“${label}”: ${ADVICE.world}`,
    decided: (label: string, fork: string) => `“${label}”, decided, on “${fork}”`,
    decide: (label: string, fork: string, advice: string) =>
      `Decide “${label}” on “${fork}”${advice ? `, ${advice}` : ''}`,
  },
  note: { kind: 'Note', swap: 'Make it a danger', swapOne: (text: string) => `Make “${text}” a danger` },
  danger: { kind: 'Danger', swap: 'Make it a note', swapOne: (text: string) => `Make “${text}” a note` },
  confirm: {
    irreversible: 'Irreversible.',
    decide: (label: string, fork: string) => ` Decide “${label}” on “${fork}”`,
    premortem: 'Pre-mortem:',
    opposite: 'Consider the opposite:',
    tripwire: 'Revisit if:',
    noPremortem: 'This fork has no pre-mortem yet. Ask the agent to write one, then decide.',
    confirm: (label: string) => `Decide “${label}”`,
    cancel: 'Cancel',
  },
  again: (label: string) => `“${label}” is already decided · click to reopen`,
  projection: (label: string, forks: number, outcomes: number, left: number) => {
    const fallen = [forks && plural(forks, 'fork'), outcomes && plural(outcomes, 'outcome')].filter(Boolean)
    const fall =
      fallen.length === 0 ? 'nothing falls' : `${fallen.join(' and ')} ${forks + outcomes === 1 ? 'falls' : 'fall'}`
    return `If “${label}”: ${fall}, ${plural(left, 'outcome')} left`
  },
  verdict: {
    title: 'Everything is decided',
    outcome: 'Outcome: ',
    possible: (outcomes: number, world: readonly string[]) =>
      `${plural(outcomes, 'outcome')} still possible${world.length > 0 ? `, as the world decides ${world.map((text) => `“${text}”`).join(', ')}` : ''}:`,
    irreversible: 'Irreversible:',
    premortem: (premortem: string) => `Pre-mortem: ${premortem}`,
    noPremortem: 'No pre-mortem',
    dangers: (dangers: number) => `${plural(dangers, 'danger')} still in play:`,
    on: (box: string) => `, on “${box}”`,
    waits: 'What waits:',
    later: (text: string, revisitWhen: string) => `${text}: revisit when ${revisitWhen}`,
    close: 'Close',
    closeVerdict: 'Close the verdict',
    copy: 'Copy the verdict',
    reopenLast: 'Reopen the last',
    copied: 'The verdict is copied.',
    selected: 'The browser refused to copy: the verdict is selected, copy it with Ctrl-C.',
  },
}

const FR: typeof EN = {
  edit: (text: string) => (text ? `Texte de « ${text} »` : 'Texte de la nouvelle boîte'),
  offscreen: {
    arrow: { left: '←', right: '→', top: '↑', bottom: '↓' },
    count: (n: number) => (n === 1 ? '1 boîte' : `${n} boîtes`),
    fresh: (n: number) => `, ${n} nouvelle${n > 1 ? 's' : ''}`,
    label: (side: keyof typeof SIDE_FR, count: number, fresh: number) =>
      `${count === 1 ? '1 boîte' : `${count} boîtes`} ${SIDE_FR[side]}${fresh > 0 ? `, ${fresh} nouvelle${fresh > 1 ? 's' : ''}` : ''} : afficher la plus proche`,
  },
  destination: {
    kind: 'Destination',
    named: (text: string) => `Destination : ${text}`,
    title: 'Ce que vise le sujet : chaque chemin est jugé à cette aune. Cliquez pour modifier.',
  },
  counts: (notes: number, dangers: number) =>
    [notes && plural(notes, 'note'), dangers && plural(dangers, 'danger')].filter(Boolean).join(', '),
  canvas: 'Canevas',
  laying: 'L’agent met ce sujet à plat.',
  box: {
    by: (actor: Actor) => `par ${who(actor)}`,
    decided: (label: string) => `décidé : ${label}`,
    irreversible: 'irréversible',
    rank: (rank: number) => `rang ${rank}`,
    next: (ranked: Ranked) => `suivante : ${why(ranked)}`,
    changesNothing: `ne change rien : ${SAME_FR.toLowerCase()}`,
    rejected: 'rejetée',
    fresh: 'nouveau depuis votre dernier Terminé',
  },
  fork: {
    new: 'Nouveau',
    irreversible: 'Irréversible',
    reopen: 'Rouvrir',
    reopenFork: (fork: string) => `Rouvrir « ${fork} »`,
    next: 'Suivante',
    nextLead: 'Suivante : ',
    nextWhy: (ranked: Ranked) => `Suivante : ${why(ranked)}`,
    changesNothing: 'Ne change rien',
    same: SAME_FR,
  },
  branch: {
    empty: (label: string) => `${label} · + issue`,
    fill: (label: string, fork: string) => `« ${label} » sur « ${fork} » ne mène nulle part : ajouter son issue`,
    chosen: (label: string) => `✓ ${label}`,
    world: (label: string) => `« ${label} » : ${ADVICE.world}`,
    decided: (label: string, fork: string) => `« ${label} », décidée, sur « ${fork} »`,
    decide: (label: string, fork: string, advice: string) =>
      `Décider « ${label} » sur « ${fork} »${advice ? `, ${advice}` : ''}`,
  },
  note: { kind: 'Note', swap: 'Passer en danger', swapOne: (text: string) => `Passer « ${text} » en danger` },
  danger: { kind: 'Danger', swap: 'Passer en note', swapOne: (text: string) => `Passer « ${text} » en note` },
  confirm: {
    irreversible: 'Irréversible.',
    decide: (label: string, fork: string) => ` Décider « ${label} » sur « ${fork} »`,
    premortem: 'Pré-mortem :',
    opposite: 'Et si l’autre branche était juste :',
    tripwire: 'À revoir si :',
    noPremortem: 'Cette fourche n’a pas encore de pré-mortem. Demandez à l’agent d’en écrire un avant de décider.',
    confirm: (label: string) => `Décider « ${label} »`,
    cancel: 'Annuler',
  },
  again: (label: string) => `« ${label} » est déjà décidée · cliquez pour rouvrir`,
  projection: (label: string, forks: number, outcomes: number, left: number) => {
    const fallen = [forks && plural(forks, 'fourche'), outcomes && plural(outcomes, 'issue')].filter(Boolean)
    const fall =
      fallen.length === 0 ? 'rien ne tombe' : `${fallen.join(' et ')} ${forks + outcomes === 1 ? 'tombe' : 'tombent'}`
    return `Si « ${label} » : ${fall}, ${plural(left, 'issue')} restante${left > 1 ? 's' : ''}`
  },
  verdict: {
    title: 'Tout est décidé',
    outcome: 'Issue : ',
    possible: (outcomes: number, world: readonly string[]) =>
      `${plural(outcomes, 'issue')} encore possible${outcomes > 1 ? 's' : ''}${world.length > 0 ? `, car le monde décide ${world.map((text) => `« ${text} »`).join(', ')}` : ''} :`,
    irreversible: 'Irréversible :',
    premortem: (premortem: string) => `Pré-mortem : ${premortem}`,
    noPremortem: 'Aucun pré-mortem',
    dangers: (dangers: number) => `${plural(dangers, 'danger')} encore en jeu :`,
    on: (box: string) => `, sur « ${box} »`,
    waits: 'En attente :',
    later: (text: string, revisitWhen: string) => `${text} : à revoir quand ${revisitWhen}`,
    close: 'Fermer',
    closeVerdict: 'Fermer le verdict',
    copy: 'Copier le verdict',
    reopenLast: 'Rouvrir la dernière',
    copied: 'Le verdict est copié.',
    selected: 'Le navigateur a refusé la copie : le verdict est sélectionné, copiez-le avec Ctrl-C.',
  },
}

export const WORDS = localized(EN, FR)
