// Every status comes from STATUSES; a comment may name 503, and a host 127.0.0.1.
const json = (body: unknown, kind?: keyof typeof STATUSES) =>
  Response.json(body, { status: kind && STATUSES[kind].status })
const stopped = () => json({ error: 'no-owner' }, 'stopped')
const hostname = '127.0.0.1'
const LIMIT = 1 << 20
