---
type: regex
pattern: '"label"\s*:\s*"(yes|no)[.!]?"'
flags: i
match: not_contains
target: { source: file, path: graph.json }
---
