// `aplat report --markdown` and `--adr`: the round's report or a commit-ready ADR (in English or French).
import {
  live,
  parseId,
  rejected,
  type Danger,
  type Fork,
  type Id,
  type Json,
  type Outcome,
  type Report,
  type Subject,
} from '@aplat/engine'

export type ReportLang = 'en' | 'fr'

const LABELS = {
  en: {
    untitled: 'Untitled subject',
    round: (r: number) => `round ${r}`,
    none: 'None.',
    decisions: 'Decisions',
    reopened: 'reopened',
    changes: 'Changes',
    removed: 'Removed',
    with: 'with',
    graph: 'Graph',
    status: (accepted: boolean, r: number) => `Status: ${accepted ? 'Accepted' : 'Proposed'} (round ${r})`,
    context: 'Context',
    destination: 'Destination',
    given: 'Given',
    excluded: 'Excluded',
    decision: 'Decision',
    irreversible: 'irreversible',
    premortem: 'pre-mortem',
    opposite: 'opposite',
    tripwire: 'tripwire',
    uncertainties: 'Open uncertainties',
    openDecision: 'Open decision',
    worldFork: 'World fork',
    probe: 'probe',
    consequences: 'Consequences',
    outcome: 'Outcome',
    danger: 'Danger',
    deferred: 'Deferred',
    revisitWhen: 'revisit when',
  },
  fr: {
    untitled: 'Sujet sans titre',
    round: (r: number) => `tour ${r}`,
    none: 'Aucun.',
    decisions: 'Décisions',
    reopened: 'rouverte',
    changes: 'Modifications',
    removed: 'Supprimé',
    with: 'avec',
    graph: 'Graphe',
    status: (accepted: boolean, r: number) => `Statut : ${accepted ? 'Accepté' : 'Proposé'} (tour ${r})`,
    context: 'Contexte',
    destination: 'Destination',
    given: 'Acquis',
    excluded: 'Hors périmètre',
    decision: 'Décision',
    irreversible: 'irréversible',
    premortem: 'pré-mortem',
    opposite: 'alternative inverse',
    tripwire: 'à revoir si',
    uncertainties: 'Incertitudes ouvertes',
    openDecision: 'Décision ouverte',
    worldFork: 'Fourche du monde',
    probe: 'test préalable',
    consequences: 'Conséquences',
    outcome: 'Issue',
    danger: 'Danger',
    deferred: 'En attente',
    revisitWhen: 'à revoir quand',
  },
} as const

const show = (value: Json | undefined) => (value === undefined ? '' : `\`${JSON.stringify(value)}\``)
const section = (title: string, lines: string[], none: string) => [
  `## ${title}`,
  '',
  ...(lines.length ? lines : [none]),
  '',
]

/**
 * A Mermaid string: each character that could close it or open markup becomes an entity code.
 * An empty string fails to parse and takes the whole chart down, so it becomes a blank.
 */
const quoted = (text: string) =>
  `"${(text || ' ').replace(/[#"<>&[\]|`]/g, (char) => `#${char.codePointAt(0)};`).replace(/\r?\n/g, '<br>')}"`

/** A user fork is a rectangle, a world fork a circle, an outcome a stadium. */
const box = (item: Fork | Outcome) => {
  const text = quoted(item.text)
  if (item.kind === 'outcome') return `([${text}])`
  return item.decidedBy === 'world' ? `((${text}))` : `[${text}]`
}

/** The forks and outcomes as a Mermaid flowchart: the chosen branch thick, rejected boxes hollow and dashed. */
function graph(subject: Subject): string[] {
  const boxes = Object.entries(subject.items).flatMap(([id, item]): [string, Fork | Outcome][] =>
    item.kind === 'fork' || item.kind === 'outcome' ? [[id, item]] : [],
  )
  if (!boxes.length) return []
  const grey = [...rejected(subject)].filter((id) => boxes.some(([key]) => key === id))
  return [
    '```mermaid',
    'flowchart LR',
    ...boxes.map(([id, item]) => `  ${id}${box(item)}`),
    ...boxes.flatMap(([id, item]) =>
      item.kind === 'fork'
        ? item.branches.flatMap(({ label, to }, index) =>
            to === null ? [] : [`  ${id} ${item.chosen === index ? '==>' : '-->'}|${quoted(label)}| ${to}`],
          )
        : [],
    ),
    ...(grey.length
      ? ['  classDef rejected fill:none,stroke:#888,stroke-dasharray:4 3', `  class ${grey.join(',')} rejected`]
      : []),
    '```',
  ]
}

export function markdown(report: Report, subject: Subject, lang: ReportLang = 'en'): string {
  const L = LABELS[lang]
  const text = (id: string) => {
    const item = Object.entries(subject.items).find(([key]) => key === id)?.[1]
    return item ? item.text : id
  }
  return [
    `# ${subject.title || L.untitled}, ${L.round(report.round)}`,
    '',
    ...section(
      L.decisions,
      report.decisions.map(
        ({ fork, label }) => `- ${text(fork)} (${fork}): ${label === null ? L.reopened : `**${label}**`}`,
      ),
      L.none,
    ),
    ...section(
      L.changes,
      report.changes.map(
        ({ path, found, left, now }) =>
          `- \`${path}\`: ${show(found)} to ${show(left)}${now === undefined ? '' : `, now ${show(now)}`}`,
      ),
      L.none,
    ),
    ...section(
      L.removed,
      report.removed.map(({ id, cascade }) => `- ${id}${cascade.length ? `, ${L.with} ${cascade.join(', ')}` : ''}`),
      L.none,
    ),
    ...section(L.graph, graph(subject), L.none),
  ].join('\n')
}

/**
 * `aplat report --adr`: a Nygard-style Architecture Decision Record built from the live graph at `round`.
 * Includes every live decision across rounds, safeguards (pre-mortem, opposite, tripwire), open world forks
 * with probes, live outcomes and dangers, deferred items, and the Mermaid graph.
 */
export function adr(subject: Subject, round: number, lang: ReportLang = 'en'): string {
  const L = LABELS[lang]
  const now = live(subject)
  const off = rejected(subject)
  const entries = Object.entries(subject.items).flatMap(([raw, item]): [Id, Subject['items'][Id]][] => {
    const id = parseId(raw)
    return id ? [[id, item]] : []
  })
  const liveForks = entries.flatMap(([id, item]): [Id, Fork][] =>
    now.has(id) && item.kind === 'fork' ? [[id, item]] : [],
  )
  const decided = liveForks.filter(([, fork]) => fork.decidedBy === 'user' && fork.chosen !== null)
  const openUser = liveForks.filter(([, fork]) => fork.decidedBy === 'user' && fork.chosen === null)
  const world = liveForks.filter(([, fork]) => fork.decidedBy === 'world')
  const outcomes = entries.flatMap(([id, item]): [Id, Outcome][] =>
    now.has(id) && item.kind === 'outcome' ? [[id, item]] : [],
  )
  const dangers = entries.flatMap(([id, item]): [Id, Danger][] =>
    item.kind === 'danger' && !off.has(id) ? [[id, item]] : [],
  )
  const accepted = openUser.length === 0 && decided.length > 0
  const contextLines = [
    ...(subject.framing.destination ? [`**${L.destination}:** ${subject.framing.destination}`] : []),
    ...subject.framing.given.map((item) => `- ${L.given}: ${item}`),
    ...subject.framing.excluded.map((item) => `- ${L.excluded}: ${item}`),
  ]
  const decisionLines = decided.map(([id, fork]) => {
    const label = fork.chosen === null ? '' : fork.branches[fork.chosen].label
    const extras = [
      fork.irreversible ? L.irreversible : '',
      fork.premortem?.trim() ? `${L.premortem}: ${fork.premortem.trim()}` : '',
      fork.opposite?.trim() ? `${L.opposite}: ${fork.opposite.trim()}` : '',
      fork.tripwire?.trim() ? `${L.tripwire}: ${fork.tripwire.trim()}` : '',
    ].filter(Boolean)
    return `- ${fork.text} (${id}): **${label}**${extras.length ? ` — ${extras.join(' · ')}` : ''}`
  })
  const openLines = [
    ...openUser.map(([id, fork]) => `- ${L.openDecision} (${id}): ${fork.text}`),
    ...world.map(
      ([id, fork]) =>
        `- ${L.worldFork} (${id}): ${fork.text}${fork.probe?.trim() ? ` — ${L.probe}: ${fork.probe.trim()}` : ''}`,
    ),
  ]
  const consequenceLines = [
    ...outcomes.map(([id, item]) => `- ${L.outcome} (${id}): ${item.text}`),
    ...dangers.map(([id, item]) => `- ${L.danger} (${id}): ${item.text}`),
    ...subject.framing.later.map((item) => `- ${L.deferred}: ${item.text} (${L.revisitWhen} ${item.revisitWhen})`),
  ]
  return [
    `# ${subject.title || L.untitled}`,
    '',
    L.status(accepted, round),
    '',
    ...section(L.context, contextLines, L.none),
    ...section(L.decision, decisionLines, L.none),
    ...(openLines.length ? section(L.uncertainties, openLines, L.none) : []),
    ...section(L.consequences, consequenceLines, L.none),
    ...section(L.graph, graph(subject), L.none),
  ].join('\n')
}
