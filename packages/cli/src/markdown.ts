// `aplat report --markdown` and `--adr`: the round's report or a commit-ready ADR.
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

const show = (value: Json | undefined) => (value === undefined ? '' : `\`${JSON.stringify(value)}\``)
const section = (title: string, lines: string[]) => [`## ${title}`, '', ...(lines.length ? lines : ['None.']), '']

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

export function markdown(report: Report, subject: Subject): string {
  const text = (id: string) => {
    const item = Object.entries(subject.items).find(([key]) => key === id)?.[1]
    return item ? item.text : id
  }
  return [
    `# ${subject.title || 'Untitled subject'}, round ${report.round}`,
    '',
    ...section(
      'Decisions',
      report.decisions.map(
        ({ fork, label }) => `- ${text(fork)} (${fork}): ${label === null ? 'reopened' : `**${label}**`}`,
      ),
    ),
    ...section(
      'Changes',
      report.changes.map(
        ({ path, found, left, now }) =>
          `- \`${path}\`: ${show(found)} to ${show(left)}${now === undefined ? '' : `, now ${show(now)}`}`,
      ),
    ),
    ...section(
      'Removed',
      report.removed.map(({ id, cascade }) => `- ${id}${cascade.length ? `, with ${cascade.join(', ')}` : ''}`),
    ),
    ...section('Graph', graph(subject)),
  ].join('\n')
}

/**
 * `aplat report --adr`: a Nygard-style Architecture Decision Record built from the live graph at `round`.
 * Includes every live decision across rounds, safeguards (pre-mortem, opposite, tripwire), open world forks
 * with probes, live outcomes and dangers, deferred items, and the Mermaid graph.
 */
export function adr(subject: Subject, round: number): string {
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
  const status = openUser.length === 0 && decided.length > 0 ? 'Accepted' : 'Proposed'
  const contextLines = [
    ...(subject.framing.destination ? [`**Destination:** ${subject.framing.destination}`] : []),
    ...subject.framing.given.map((item) => `- Given: ${item}`),
    ...subject.framing.excluded.map((item) => `- Excluded: ${item}`),
  ]
  const decisionLines = decided.map(([id, fork]) => {
    const label = fork.chosen === null ? '' : fork.branches[fork.chosen].label
    const extras = [
      fork.irreversible ? 'irreversible' : '',
      fork.premortem?.trim() ? `pre-mortem: ${fork.premortem.trim()}` : '',
      fork.opposite?.trim() ? `opposite: ${fork.opposite.trim()}` : '',
      fork.tripwire?.trim() ? `tripwire: ${fork.tripwire.trim()}` : '',
    ].filter(Boolean)
    return `- ${fork.text} (${id}): **${label}**${extras.length ? ` — ${extras.join(' · ')}` : ''}`
  })
  const openLines = [
    ...openUser.map(([id, fork]) => `- Open decision (${id}): ${fork.text}`),
    ...world.map(
      ([id, fork]) => `- World fork (${id}): ${fork.text}${fork.probe?.trim() ? ` — probe: ${fork.probe.trim()}` : ''}`,
    ),
  ]
  const consequenceLines = [
    ...outcomes.map(([id, item]) => `- Outcome (${id}): ${item.text}`),
    ...dangers.map(([id, item]) => `- Danger (${id}): ${item.text}`),
    ...subject.framing.later.map((item) => `- Deferred: ${item.text} (revisit when ${item.revisitWhen})`),
  ]
  return [
    `# ${subject.title || 'Untitled subject'}`,
    '',
    `Status: ${status} (round ${round})`,
    '',
    ...section('Context', contextLines),
    ...section('Decision', decisionLines),
    ...(openLines.length ? section('Open uncertainties', openLines) : []),
    ...section('Consequences', consequenceLines),
    ...section('Graph', graph(subject)),
  ].join('\n')
}
