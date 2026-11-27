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
- Ownership is a kernel lock: the owner holds `flock(2)` on the subject's `lock` file for its whole life, through `bun:ffi` since Bun has no `flock`. The kernel releases it however the process ends, in any PID namespace. When no server runs, `aplat apply` holds it for one call.
- Every request names the version its actor last saw. The owner computes each operation's footprint, the items whose meaning it depends on (for a decision, the fork, everything reachable from it and what is attached to them; for any change, the forks above it), and refuses the request with a named conflict if another actor changed one of them since. Clients do not choose what to protect, so an actor cannot forget to.
- Every request carries an idempotency key, stored with a hash of its operations and its result.
- Undo and redo are per actor and path by path, and are themselves logged operations. An undo that would change nothing or break an invariant is refused without being logged, so the stack never sticks.
- The actor comes from the credential, never from the request: the page's token, kept in the URL fragment and the tab's `sessionStorage`, makes it the user; the CLI's token, with its session name, makes it one agent session. The tokens keep the agent's tools from acting as the user by mistake; they cannot stop a hostile process running as the same OS user, and the agent is trusted to cooperate. The server also checks `Host` and `Origin`.
- A decision belongs to the user. Only the user decides and closes a round, and while a fork is decided no agent may change what the decision depends on; the agent can still annotate it.
- Inside a git repository, a subject lives in the repository's git common directory, shared by its worktrees and never committed; outside one, in `~/.aplat`. What a subject decided is kept by exporting its report.

The details are in [the subject format](../format.md).

Each rule is an established pattern, cited in [the sources](../sources.md#protocol-and-engine):

- The version plus footprint check is optimistic concurrency control with backward validation (Kung and Robinson, 1981). The footprint is the read set, checked against the writes committed since the actor's version. That is why the owner computes it and why an actor's own writes never conflict with it.
- A log entry's patch holds the before and after image of each path, as a write-ahead log does, so the subject at an older version comes from rewinding the current one.
- Per-actor undo that leaves other actors' later writes in place is selective undo (Prakash and Knister, 1994).
- An undo is judged as its inverse sent as a request: undo as a concurrent inverse (Sun, 2002). The footprint of the inverse of its patch is checked against what others wrote after the reverted entry; each decision it puts back is checked from the request's `base`, as a `decide` would be, and the undo of a decision, a reopening, lands no decision.
- No CRDT. A CRDT always merges, so it has nowhere to put a refusal: measured, Yjs accepted an agent deleting a fork the user had just decided. The decision-context rule needs an authority that can say no.

Two more adversarial reviews ran against prototypes of drafts of this format. The first found 33 failures (undo after redo, cascades past client-chosen checks, a torn log line left in place, a worktree seeing an empty subject, one shared token letting anyone act as the user, log merges in git…). The second found 21 in the revision, including two that made a lock based on a process id unsound: a race between two takers, and a live owner looking dead from another PID namespace. A probe then showed that `bun:sqlite` takes no lock other processes see, while `flock(2)` through `bun:ffi` gave one owner among 20 concurrent takers, refused a taker from another PID namespace, and freed itself when its owner was killed. A third review confirmed those fixes and found the last holes: an agent able to recreate a fork already decided, stale edits of the title, and protection that stopped one level under a decision. It also showed that no credential can separate the user from an agent that relays the user's URL, which is why the threat model above is stated. The rules above and in the format are the ones that removed these failures; the probes of the three reviews become the engine's first tests.

## Consequences

- Authorship, the report of what the user touched, history and undo are all reads of one log.
- A crash at any point leaves a state that replays to the same result.
- Two actors on one machine are covered; editing the same subject from two machines is not. That would need a CRDT, at the cost of a binary canonical file and of the refusals above.
- The log grows with every committed gesture. Drags commit on release only, so a subject's log stays small (about 900 KB after 2,000 drags in the review's probe). Compaction waits until a real log passes 10 MB.
