// `aplat report --markdown`: the round's report as a page a project may commit.
import { rejected, type Fork, type Json, type Outcome, type Report, type Subject } from '@aplat/engine'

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
