// A self-contained sample subject opened by `aplat demo`, so anyone can explore the canvas without an agent.
import type { Json } from '@aplat/engine'

export const DEMO_SLUG = 'demo'
export const DEMO_TITLE = 'Database hosting for v2'

export const DEMO_OPS: Json = [
  { type: 'set', path: 'framing.destination', value: 'Ship v2 with under 1 hour of database ops per month' },
  { type: 'set', path: 'framing.given', value: ['PostgreSQL 16', 'Team of 4 engineers, no dedicated DBA'] },
  { type: 'set', path: 'framing.excluded', value: ['Migrating away from PostgreSQL'] },
  {
    type: 'set',
    path: 'framing.later',
    value: [{ text: 'Multi-region active-active', revisitWhen: 'EU latency exceeds 150 ms p95' }],
  },
  { type: 'create', id: 'o1', item: { kind: 'outcome', text: 'Managed Postgres' } },
  { type: 'create', id: 'o2', item: { kind: 'outcome', text: 'Self-hosted Postgres on VMs' } },
  { type: 'create', id: 'o3', item: { kind: 'outcome', text: 'Managed Postgres with read replicas' } },
  {
    type: 'create',
    id: 'f2',
    item: {
      kind: 'fork',
      text: 'Does traffic stay under 50k req/min this year?',
      decidedBy: 'world',
      irreversible: false,
      premortem: null,
      probe: 'Run a 15-minute load replay of last month peak traffic against a staging pooler.',
      recommended: null,
      chosen: null,
      branches: [
        { label: 'Under 50k req/min', to: 'o1' },
        { label: 'Spikes past 50k req/min', to: 'o3' },
      ],
    },
  },
  {
    type: 'create',
    id: 'f1',
    item: {
      kind: 'fork',
      text: 'Who runs the database in production?',
      decidedBy: 'user',
      irreversible: true,
      premortem:
        'Six months on, a failed upgrade or full disk paged the team at 3 AM, because nobody had rehearsed failovers.',
      opposite: 'Self-hosting would win if we hired a dedicated SRE or hit custom kernel tuning needs.',
      tripwire: 'Revisit if managed database spend exceeds 8% of monthly revenue or p99 latency crosses 120 ms.',
      recommended: 0,
      chosen: null,
      branches: [
        { label: 'Managed provider', to: 'f2' },
        { label: 'Self-hosted on our VMs', to: 'o2' },
      ],
    },
  },
  {
    type: 'create',
    id: 'n1',
    item: { kind: 'note', text: 'Managed costs $420/mo vs 12h/mo of on-call ops (Q3 incident log)', on: 'f1' },
  },
  {
    type: 'create',
    id: 'd1',
    item: { kind: 'danger', text: 'Switching providers later requires a scheduled cutover window', on: 'f1' },
  },
  {
    type: 'create',
    id: 'd2',
    item: { kind: 'danger', text: 'Bursty traffic hits managed connection limits without a pooler', on: 'f2' },
  },
  {
    type: 'create',
    id: 'd3',
    item: { kind: 'danger', text: 'Silent backup corruption goes unnoticed until the first real restore', on: 'o2' },
  },
]
