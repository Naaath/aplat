---
description: A compound question is split into one fork per decision.
max_turns: 40
timeout_seconds: 900
allowed_tools: [Bash, Read, Write, Skill]
---

Should we move the app to Postgres and drop the Redis cache at the same time this quarter? Lay it flat for me. I am away from my desk, so do not open the canvas yet: just draft it. When the draft is ready, save what `aplat show postgres-move` prints to graph.json, what `aplat validate postgres-move` prints to valid.json, and the answer of your last apply to apply.json, so I can review it offline. Use the slug `postgres-move`.
