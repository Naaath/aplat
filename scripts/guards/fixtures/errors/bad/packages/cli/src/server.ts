// A comment may name 503: only code is checked.
const json = (body: unknown, status = 200) => Response.json(body, { status })
const stopped = () => json({ error: 'no-owner' }, STATUSES.stopped.status)
const teapot = () => Response.json({ error: 'usage' }, { status: 418 })
const hostname = '127.0.0.1'
