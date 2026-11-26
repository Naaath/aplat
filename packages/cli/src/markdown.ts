// `aplat report --markdown`: the round's report as a page a project may commit.
import type { Json, Report, Subject } from '@aplat/engine'

const show = (value: Json | undefined) => (value === undefined ? '' : `\`${JSON.stringify(value)}\``)
const section = (title: string, lines: string[]) => [`## ${title}`, '', ...(lines.length ? lines : ['None.']), '']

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
  ].join('\n')
}
