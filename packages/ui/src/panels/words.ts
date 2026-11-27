// Every word the panels write, in one place, in the glossary's words: changing the page's language is this file,
// with the other folders' words.ts. Pure.
export const WORDS = {
  inspector: {
    title: 'Selected box',
    kind: { fork: 'Fork', outcome: 'Outcome', note: 'Note', danger: 'Danger', frame: 'Frame' },
    text: 'Text',
    decidedBy: 'Who decides',
    user: 'You (a square)',
    world: 'The world (a circle)',
    recommended: 'The agent recommends',
    none: 'Nothing',
    branch: (index: number) => `Branch ${index + 1}`,
    leadsTo: (text: string) => `→ ${text}`,
    nowhere: 'Leads nowhere yet',
    irreversible: 'Irreversible: hard to undo',
    premortem: 'Pre-mortem',
    attached: (kind: 'note' | 'danger') => (kind === 'note' ? 'Notes' : 'Dangers'),
    add: (kind: 'note' | 'danger') => `Add a ${kind}`,
  },
  ranking: {
    title: 'To decide',
    none: 'Every fork you decide is decided.',
    show: (fork: string) => `Show “${fork}” on the canvas`,
    noRecommendation: 'no recommendation',
    same: 'Change nothing',
    sameWhy: 'Both branches lead to the same thing',
  },
}
