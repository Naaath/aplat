# 0001. One owner per open subject, and the log is the record

Status: accepted

## Context

Two actors edit the same subject: the user in the browser and the agent through the CLI. An adversarial review of an earlier design (two writers racing on one file through a lock, the state file written before the log) proved eight failures by running them:

1. A crash between writing the state file and appending the log left them disagreeing; the next write then silently overwrote the agent's change.
2. A lock left by a killed writer blocked every later write.
3. The agent had no command to write, so its edits bypassed history and overwrote the user's.
4. Watching `<slug>/subject.json` stopped after the first temp-file rename, and `wait` missed "Done".
5. A decision committed after the agent restructured the fork kept a different outcome than the one the user saw.
6. Record-level undo either erased the agent's edit or refused the user's undo; the log could not rebuild an undo stack.
7. Any web page could write to the local server and read the subject.
8. The package boundaries leaked (fixed since, by `scripts/guards/deps.ts` and project references).

The same problem is solved the same way by collaborative editors (Figma's multiplayer server is "the ultimate authority on what the document looks like"; tldraw's sync server), by language servers that own the buffer, and by databases with a write-ahead log.

## Decision

- While a subject is open, one process owns it: the server started by `aplat open`. The page and the agent send it operations; neither writes the files.
- The log is the record. An operation is appended to `<slug>/log.jsonl` and flushed before it counts. `<slug>/subject.json` is a snapshot that replaying the log reproduces; on start, entries newer than the snapshot are replayed.
- When no server runs, `aplat apply` owns the subject for the duration of one call, behind a lock that names its process; a lock whose process is dead is taken over.
- Every operation carries what its actor saw (`expect`). If any of it changed, the operation is refused with a named conflict.
- Every request carries an idempotency key, stored with a hash of its operations and its result.
- Undo is per actor and field by field. It is itself an operation that names the entry it undoes.
- The server answers only requests that carry its token, name it in `Host`, and come from its own origin.

The details are in [the subject format](../format.md).

## Consequences

- Authorship, the report of what the user touched, history and undo are all reads of one log.
- A crash at any point leaves a state that replays to the same result.
- Two actors on one machine are covered; editing the same subject from two machines is not. That would need a CRDT (Yjs is the fallback named by the research), at the cost of a binary canonical file.
- The log grows with every committed gesture. Drags commit on release only, so a subject's log stays small (about 900 KB after 2,000 drags in the review's probe). Compaction waits until a real log passes 10 MB.
