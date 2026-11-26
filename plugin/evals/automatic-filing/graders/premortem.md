---
type: regex
pattern: '"premortem"\s*:\s*"[^"]{20,}'
target: { source: file, path: graph.json }
---
