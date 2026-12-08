// Every word the page's frame writes, in one place, in the glossary's words (English and French).
import type { AgentChange, Id, Target } from '@aplat/engine'
import { locale, localized } from '../sync/locale.ts'

type Field = Exclude<Extract<AgentChange, { what: 'changed' }>['fields'][number], '$item'>

const FIELD_EN: Record<Field, string> = {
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

const FIELD_FR: Record<Field, string> = {
  kind: 'le type',
  text: 'le texte',
  decidedBy: 'qui décide',
  irreversible: 'son caractère irréversible',
  premortem: 'le pré-mortem',
  opposite: 'ce qui rendrait l’autre branche juste',
  tripwire: 'le critère de révision',
  probe: 'le test préalable',
  recommended: 'la recommandation',
  chosen: 'la décision',
  'branches.0.label': 'un libellé de branche',
  'branches.1.label': 'un libellé de branche',
  'branches.0.to': 'la destination d’une branche',
  'branches.1.to': 'la destination d’une branche',
  on: 'son rattachement',
  at: 'sa position',
  size: 'sa taille',
}

/** The subject's own fields, by name. */
export const TOP: Record<Exclude<Target, Id>, string> = localized(
  {
    title: 'Title',
    'framing.destination': 'Destination',
    'framing.given': 'What is given',
    'framing.excluded': 'What is excluded',
    'framing.later': 'What waits',
  },
  {
    title: 'Titre',
    'framing.destination': 'Destination',
    'framing.given': 'Acquis',
    'framing.excluded': 'Hors périmètre',
    'framing.later': 'En attente',
  },
)

const listed = (words: string[], conj: string) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} ${conj} ${words.at(-1)}`

/** What an agent did to a box: created, deleted, replaced it (deleted then created under its id), or which fields. */
export function what(change: AgentChange): string {
  const fr = locale() === 'fr'
  if (change.what === 'created') return fr ? 'créé' : 'created'
  if (change.what === 'deleted') return fr ? 'supprimé' : 'deleted'
  if (change.fields.includes('$item')) return fr ? 'l’a remplacé' : 'replaced it'
  const map = fr ? FIELD_FR : FIELD_EN
  const fields = listed(
    [...new Set(change.fields.flatMap((field) => (field === '$item' ? [] : [map[field]])))],
    fr ? 'et' : 'and',
  )
  return fields ? (fr ? `a modifié ${fields}` : `changed ${fields}`) : fr ? 'l’a modifié' : 'changed it'
}

export const quote = (text: string) => `“${text}”`

const EN = {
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
    langLabel: 'Switch language (EN / FR)',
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

const FR: typeof EN = {
  page: (title: string) => (title ? `${title} · Aplat` : 'Aplat'),
  canvas: 'Canevas',
  locked: 'Cette page ne peut pas ouvrir le sujet',
  top: {
    untitled: 'Sujet sans titre',
    open: (n: number) => `${n} ouverte${n > 1 ? 's' : ''}`,
    everythingDecided: 'Tout est décidé',
    decided: (n: number) => `${n} décidée${n > 1 ? 's' : ''}`,
    sending: 'Envoi…',
    sent: 'Envoyé : l’agent a reçu ce tour',
    empty: 'Rien à envoyer pour l’instant',
    stopped: 'Cette page ne peut plus modifier le sujet',
    irreversible: (n: number) => `${n} irréversible${n > 1 ? 's' : ''}`,
    outcomes: (n: number) => (n === 1 ? '1 issue possible' : `${n} issues possibles`),
    undo: 'Annuler (Ctrl+Z)',
    redo: 'Rétablir (Ctrl+Shift+Z)',
    hide: 'Masquer les rejetées',
    zoom: (zoom: number) => `${Math.round(zoom * 100)} %`,
    fit: 'Tout afficher (Shift+1)',
    json: 'JSON',
    jsonTitle: 'Ce que l’agent relit',
    langLabel: 'Changer de langue (FR / EN)',
    close: 'Fermer',
    done: 'Terminé',
    doneWhat: '· renvoyer ce tour à l’agent',
  },
  changes: {
    title: (agents: boolean) => `Modifié par ${agents ? 'les agents' : 'l’agent'} depuis votre dernier Terminé`,
    count: (n: number) => (n === 1 ? '1 modification' : `${n} modifications`),
    none: 'L’agent n’a rien modifié depuis votre dernier Terminé.',
    agent: 'L’agent',
  },
  notice: {
    subject: 'le sujet',
    conflict: (user: boolean, name: string, v: string) =>
      `${user ? 'Une autre page' : 'L’agent'} a modifié ${name} (entrée ${v}) pendant votre action ; elle n’a pas été appliquée. Le canevas affiche la dernière version.`,
    forbidden: 'aplat n’autorise pas cette modification.',
    unchanged: 'Rien n’a changé : le sujet contient déjà cette valeur.',
    premortem: (name: string) =>
      `Non modifié : ${name} est décidée et une fourche irréversible décidée exige un pré-mortem.`,
    broken: 'aplat a refusé cette modification : le sujet ne serait plus cohérent.',
    loop: (name: string) => `Non modifié : ${name} bouclerait sur une boîte en amont.`,
    refused: (error: string) => `aplat a refusé cette modification (${error}).`,
    lost: 'La connexion à aplat a été coupée.',
    silent: 'aplat ne répond plus.',
    retrying: ' Nouvelle tentative…',
    waiting: (n: number) =>
      n === 1 ? ' 1 modification en attente d’envoi.' : ` ${n} modifications en attente d’envoi.`,
    dismiss: 'Fermer',
  },
  stopped: {
    title: 'aplat s’est arrêté ou a redémarré.',
    run: ' Lancez ',
    command: (slug: string) => (slug ? `aplat open ${slug}` : 'aplat open'),
    unnamed: ' avec le nom de ce sujet',
    after: ' puis ouvrez la nouvelle URL affichée. Cette page ne peut plus modifier le sujet.',
    unsaved: 'Non enregistré :',
    saved: 'Tout ce que vous avez fait sur cette page est enregistré.',
  },
}

export const WORDS = localized(EN, FR)
