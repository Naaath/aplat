---
type: regex
pattern: '"label"\s*:\s*"[^"]*(keep|stay|nothing|current|wait|neither|status quo|as is|leave|don.t)'
flags: i
target: { source: file, path: graph.json }
---
