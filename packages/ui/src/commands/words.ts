// Every word the gestures say, in one place, in the glossary's words (English and French).
import type { Item, Ranked } from '@aplat/engine'
import { locale, localized } from '../sync/locale.ts'

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const KIND_FR: Record<Item['kind'], string> = {
  fork: 'fourche',
  outcome: 'issue',
  note: 'note',
  danger: 'danger',
  frame: 'cadre',
}

const kindFr = (kind: string) => Object.entries(KIND_FR).find(([key]) => key === kind)?.[1] ?? kind

export const SAID = localized(
  {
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
  },
  {
    everythingDecided: (only: string | undefined, outcomes: number) =>
      `Tout est décidé : ${only ?? `${plural(outcomes, 'issue')} encore possible${outcomes > 1 ? 's' : ''}`}.`,
    decided: (fork: string, label: string, fell: number, verdict: string) =>
      `Décidé « ${fork} » : ${label}. ${plural(fell, 'issue')} rejetée${fell > 1 ? 's' : ''}.${verdict ? ` ${verdict}` : ''}`,
    notDecided: (fork: string) => `Non décidé : « ${fork} » reste inchangée.`,
    reopened: (fork: string, back: number) => `Rouvert « ${fork} ». ${plural(back, 'issue')} de retour en jeu.`,
    notReopened: (fork: string) => `Non rouvert : « ${fork} » reste décidée.`,
    swapped: (text: string, kind: Item['kind']) => `« ${text} » est maintenant : ${KIND_FR[kind]}.`,
    notSwapped: (text: string, kind: Item['kind']) => `Non modifié : « ${text} » reste : ${KIND_FR[kind]}.`,
    written: (text: string) => `Texte mis à jour : « ${text} ».`,
    tidied: (moved: number) =>
      `Rangé : ${moved === 1 ? '1 boîte déplacée' : `${moved} boîtes déplacées`}. Annuler les remet en place.`,
    connected: (label: string, to: string) => `« ${label} » mène maintenant à « ${to} ».`,
    notConnected: (label: string, loop: boolean) =>
      `Non relié : « ${label} » garde sa destination${loop ? ', car le lien formerait une boucle' : ''}.`,
    attached: (text: string, on: string) => `« ${text} » est maintenant rattaché à « ${on} ».`,
    notAttached: (text: string) => `Non déplacé : « ${text} » reste à sa place.`,
    boxes: (n: number) => `${n} boîtes`,
    deleted: (what: string) => `Supprimé : ${what}. Annuler le rétablit.`,
    notDeleted: (what: string) => `Non supprimé : ${what} reste en place.`,
    notChanged: (text: string) => `Non modifié : « ${text} » reste inchangé.`,
    keptBranch: (label: string, fork: string) =>
      `Conservé uniquement « ${label} » sur « ${fork} ». Annuler rétablit la fourche.`,
    nowOutcome: (text: string) => `« ${text} » est maintenant une issue.`,
    nowFork: (text: string) => `« ${text} » est maintenant une fourche : écrivez sa question, Entrée pour valider.`,
    premortemFirst: 'Irréversible : rédigez d’abord le pré-mortem, puis décidez.',
    accepted: (n: number, left: number) =>
      `${plural(n, 'recommandation')} acceptée${n > 1 ? 's' : ''}${left > 0 ? ` · ${left} irréversible${left > 1 ? 's' : ''} à trancher vous-même` : ''}`,
    linkFrom: 'Un lien part d’une fourche, d’une note ou d’un danger.',
    noFreeBranch: 'Les deux branches mènent déjà quelque part : glissez la branche pour la rediriger.',
    created: (kind: Item['kind']) => `Nouveau (${KIND_FR[kind]}) : écrivez son texte, Entrée pour valider.`,
    notWritten: (text: string) => `Non modifié : « ${text} » reste inchangé.`,
  },
)

export const quote = (text: string) => `“${text}”`

/** A gesture as the user made it, named for what the owner never confirmed and for what an undo takes back. */
export const GESTURE = localized(
  {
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
  },
  {
    undo: 'Annuler',
    redo: 'Rétablir',
    branch: (index: number) => `branche ${index + 1}`,
    decide: (label: string, fork: string) => `Décider ${label} sur ${fork}`,
    reopen: (fork: string) => `Rouvrir ${fork}`,
    done: 'Terminé : renvoyer ce tour à l’agent',
    box: 'une boîte',
    swap: (box: string, kind: 'note' | 'danger') => `Passer ${box} en ${KIND_FR[kind]}`,
    move: (box: string) => `Déplacer ${box}`,
    other: 'Une modification du sujet',
  },
)

/** What an undo or a redo says. */
export const TAKEN = localized(
  {
    nothing: (type: 'undo' | 'redo') => (type === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.'),
    done: (type: 'undo' | 'redo', gesture: string) => `${type === 'undo' ? 'Undone' : 'Redone'}: ${gesture}.`,
    refused: (type: 'undo' | 'redo', error: string) =>
      `Not ${type === 'undo' ? 'undone' : 'redone'}: aplat refused it (${error}).`,
    blocked: (type: 'undo' | 'redo', gone: boolean, box: string) =>
      `Not ${type === 'undo' ? 'undone' : 'redone'}: the agent ${gone ? 'deleted' : 'changed'} ${box} after it. ${type === 'undo' ? 'Undo again to take back' : 'Redo again to put back'} the one before.`,
  },
  {
    nothing: (type: 'undo' | 'redo') => (type === 'undo' ? 'Rien à annuler.' : 'Rien à rétablir.'),
    done: (type: 'undo' | 'redo', gesture: string) => `${type === 'undo' ? 'Annulé' : 'Rétabli'} : ${gesture}.`,
    refused: (type: 'undo' | 'redo', error: string) =>
      `Non ${type === 'undo' ? 'annulé' : 'rétabli'} : aplat l’a refusé (${error}).`,
    blocked: (type: 'undo' | 'redo', gone: boolean, box: string) =>
      `Non ${type === 'undo' ? 'annulé' : 'rétabli'} : l’agent a ${gone ? 'supprimé' : 'modifié'} ${box} depuis. ${type === 'undo' ? 'Annulez encore' : 'Rétablissez encore'} pour la précédente.`,
  },
)

/** The context menu's items, and how it writes a command's keys. */
export const MENU = localized(
  {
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
  },
  {
    title: 'Actions',
    decide: (label: string) => `Décider « ${label} »`,
    reopen: 'Rouvrir',
    swap: (kind: 'note' | 'danger') => (kind === 'note' ? 'Passer en danger' : 'Passer en note'),
    zoomBox: 'Zoomer sur cette boîte',
    newHere: (kind: string) => `Nouveau (${kindFr(kind)}) ici`,
    free: (kind: string) => `${kind === 'note' ? 'Note' : 'Danger'} libre`,
    recommend: (label: string) => `Recommander « ${label} »`,
    irreversible: (now: boolean) => (now ? 'Marquer réversible' : 'Marquer irréversible'),
    hand: (toWorld: boolean) => (toWorld ? 'Le monde décide (cercle)' : 'Je décide (carré)'),
    keep: (label: string) => `Garder uniquement « ${label} »`,
    toOutcome: 'Réduire en issue',
    toFork: 'Transformer en fourche',
    detach: 'Détacher',
    frameSelection: 'Encadrer la sélection',
    accept: 'Accepter les recommandations',
    canvas: 'Canevas',
    selection: (n: number) => `${n} boîtes`,
    branch: (label: string) => `Branche « ${label} »`,
    attach: (kind: 'note' | 'danger') => (kind === 'note' ? 'Ajouter une note' : 'Ajouter un danger'),
    edit: 'Modifier le texte',
    delete: 'Supprimer',
    fit: 'Tout afficher',
    tidy: 'Ranger le canevas',
    undo: 'Annuler',
    redo: 'Rétablir',
    keys: (keys: string, mac: boolean) => keys.replace('Mod', mac ? '⌘' : 'Ctrl'),
  },
)

/**
 * Why a fork ranks where it does: highest pruning leverage (`rejects`) first, with reversible forks ahead of
 * irreversible ones on ties (ADR 0002).
 */
export function why({ irreversible, rejects }: Ranked, short = false): string {
  const fr = locale() === 'fr'
  if (rejects === 0) {
    if (irreversible) return short ? '' : fr ? 'irréversible' : 'irreversible'
    return fr ? 'première à gauche' : 'first from the left'
  }
  const outcomes = fr ? `issue${rejects === 1 ? '' : 's'}` : `outcome${rejects === 1 ? '' : 's'}`
  if (short) return fr ? `rejette ${rejects}+ ${outcomes}` : `rejects ${rejects}+ ${outcomes}`
  if (fr) {
    return irreversible
      ? `rejette ${rejects} ${outcomes} dans tous les cas · irréversible`
      : `rejette ${rejects} ${outcomes} dans tous les cas`
  }
  return irreversible
    ? `rejects ${rejects} ${outcomes} whichever branch · irreversible`
    : `rejects ${rejects} ${outcomes} whichever branch`
}

/** What a box the user creates says until they write its text. */
export const NEW = localized(
  {
    fork: 'New question?',
    outcome: '',
    note: '',
    danger: '',
    frame: 'Frame',
    unwritten: 'To be written',
    yes: 'Yes',
    no: 'No',
  },
  {
    fork: 'Nouvelle question ?',
    outcome: '',
    note: '',
    danger: '',
    frame: 'Cadre',
    unwritten: 'À rédiger',
    yes: 'Oui',
    no: 'Non',
  },
)

/** The toolbar's tools, and what the hint line says of each. */
export const TOOLS = localized(
  {
    label: 'Tools',
    select: 'Select',
    link: 'Link',
    fork: 'Fork',
    outcome: 'Outcome',
    note: 'Note',
    danger: 'Danger',
    frame: 'Frame',
  },
  {
    label: 'Outils',
    select: 'Sélection',
    link: 'Relier',
    fork: 'Fourche',
    outcome: 'Issue',
    note: 'Note',
    danger: 'Danger',
    frame: 'Cadre',
  },
)

const ON_A_BOX_EN = ' (on a box to attach it)'
const ON_A_BOX_FR = ' (sur une boîte pour le rattacher)'

export const HINT = localized(
  {
    select: 'Double-click: write · drag: move · right-click: actions · middle button or Space + drag: move around',
    link: 'Drag from one box to another to link them · Escape to cancel',
    place: (kind: Item['kind']) =>
      `Click the canvas to place ${kind === 'outcome' ? 'an' : 'a'} ${kind}${kind === 'note' || kind === 'danger' ? ON_A_BOX_EN : ''} · Escape to cancel`,
  },
  {
    select:
      'Double-clic : écrire · glisser : déplacer · clic droit : actions · clic molette ou Espace + glisser : naviguer',
    link: 'Glissez d’une boîte à une autre pour les relier · Échap pour annuler',
    place: (kind: Item['kind']) =>
      `Cliquez sur le canevas pour poser (${KIND_FR[kind]})${kind === 'note' || kind === 'danger' ? ON_A_BOX_FR : ''} · Échap pour annuler`,
  },
)
