# The subject format

Load when: reading or writing a subject's files, adding an operation, or changing the CLI's or the server's protocol. Why it is shaped this way: [ADR 0001](adr/0001-one-owner-and-a-log.md). Words: [GLOSSARY.md](../GLOSSARY.md).

## Where a subject lives

A subject is a folder named by its slug (`[a-z0-9-]+`):

- Inside a git repository: `<git-common-dir>/aplat/<slug>/`, where `<git-common-dir>` is `git rev-parse --path-format=absolute --git-common-dir`. Every worktree of the repository, Claude Code's included, opens the same subjects; nothing there is ever committed, and `git clean` never touches it.
- Outside any repository: `~/.aplat/<slug>/`, one namespace for the whole machine.

A subject's files are working state. What a subject decided is kept by exporting its report (`aplat report --markdown`), which the user may keep or commit. The folder is mode 0700 and every file aplat writes in it 0600: only its user reads them.

```
<slug>/
  log.jsonl      the record: one committed entry per line
  subject.json   the snapshot: the subject after entry `version`
  lock           held with flock(2) by the owning process for its whole life
  server.json    the running server: { pid, port, pageToken, agentToken }
  open.html      the file `aplat open` hands the browser, which leads to the page's URL; gone with server.json
  requests.jsonl one line per request the owner handled, answered or refused; written, never read
  crash-<time>.txt  the stack of an unexpected error, which the CLI's `internal` answer names
```

## The snapshot

```json
{
  "formatVersion": 1,
  "version": 42,
  "title": "Automatic filing",
  "framing": {
    "destination": "The file reaches the funder without a manual step",
    "given": ["E-signature is in place"],
    "excluded": ["Paper filing"],
    "later": [{ "text": "Funders without an API", "revisitWhen": "we meet one" }]
  },
  "items": {
    "f1": {
      "kind": "fork",
      "text": "Does the filing leave without a manual step?",
      "decidedBy": "user",
      "irreversible": true,
      "premortem": "Six months on, incomplete files went out, because nothing checked them first.",
      "recommended": 0,
      "chosen": null,
      "branches": [
        { "label": "Yes", "to": "f2" },
        { "label": "No", "to": "o3" }
      ],
      "at": { "x": 0, "y": 120 }
    },
    "o3": { "kind": "outcome", "text": "Manual filing on the portal", "at": { "x": 290, "y": 200 } },
    "n1": { "kind": "note", "text": "3 schools out of 4 ask for it", "on": "f1", "at": { "x": 20, "y": 200 } },
    "d1": { "kind": "danger", "text": "A filing cannot be recalled", "on": "f1", "at": { "x": 20, "y": 260 } },
    "fr1": {
      "kind": "frame",
      "text": "Track: the school keeps control",
      "at": { "x": 260, "y": 160 },
      "size": { "w": 520, "h": 300 }
    }
  }
}
```

The engine implements this section: the types are in `packages/engine/src/model.ts`, and its tests are the source of truth.

- The empty subject is `{ formatVersion: 1, version: 0, title: "", framing: { destination: "", given: [], excluded: [], later: [] }, items: {} }`. Replaying the log from it gives the snapshot exactly. `formatVersion` changes only with a breaking change, and each bump ships one pure `upgrade` function, tested against a saved log: it rewrites the log's entries, paths and operations included, and the snapshot is rebuilt from them (upcasting, in Greg Young's _Versioning in an Event Sourced System_).
- Every field of every kind is always written; an unset value is `null`. Item ids are chosen by the creating actor and unique within the subject.
- An item id is lowercase letters followed by digits (`f1`, `o3`, `fr12`), so it never reads as `title` or `framing`, nor holds a dot.
- A fork has two branches. `to` is a fork, an outcome or `null` (an empty port). `decidedBy` is `user` (drawn as a square) or `world` (a circle). `chosen` and `recommended` are a branch index or `null`. A note or a danger is `on` an item, or on `null`.
- A danger is part of what its box leads to; a note is commentary. So a fork changes nothing (`packages/engine/src/reduce.ts`) only when its two branches lead to the same forks and outcomes with the same dangers, notes aside.
- Positions (`at`, `size`) are data: only the user's gestures or an explicit tidy change them. They carry no meaning, so they never cause a conflict. An agent's `set <id>.at` is such a tidy: the page moves that box, and no other.
- `at` and `size` may be `null`: the agent creates boxes without placing them, and may leave both out of a `create`, which reads them as `null`. The page draws an unplaced box where the engine's `place` puts it, and keeps it there while the page lives. It writes nothing until the user drags a box: that request also sets `at` for every box still unplaced, where it is drawn, so the layout the user arranged is the one every later load draws. The target of a branch goes one 400 column to the right of its fork, level with it for branch 0 and 88 lower for branch 1; a note or a danger goes 16 to the right of and 88 below its item; a box nothing hangs from goes at x 0, 24 below the lowest box. A box that comes within 24 of that spot, frames aside, pushes it down to 24 below itself, until none does, so the tags on two boxes' borders never meet. Sizes are the page's, measured from the text with its fonts (`packages/ui/src/canvas/boxes.ts`): a fork is 220 wide and as tall as its text and as its two branch labels one above the other, which wrap in the 168 left of the column, and keeps its column clear up to 24 short of the next. An outcome is 200 wide, a note or a danger 240, each as tall as its text: no text is ever cut.

### Paths

A path names one field: `title`, `framing.destination`, `<id>.text`, `<id>.branches.0.label`, `<id>.branches.1.to`, `<id>.chosen`, `<id>.at`… The whole item is `<id>.$item`. Patches speak in paths, so undoing one branch's change never touches the other branch.

`<id>.$item` covers every field path of the item: a change to it, a create or a delete, is a change to each of its fields, positions included, and a change to any field is a change within it. So creating or deleting an item changes that item for conflicts and for the decision context, and an undo of a create keeps the item when another actor wrote any of its fields since.

### Invariants

Checked after the last of a request's operations is applied, before anything is written, by `packages/engine/src/invariants.ts`. A request that breaks one is refused with `invalid`, the invariant's name as `reason` and an item that breaks it:

1. `two-branches`: a fork has exactly two branches. The type of a fork's `branches` holds exactly two, so a parsed request cannot break it.
2. `no-dangling`: every `to` names an existing fork or outcome, and every `on` an existing item.
3. `no-cycle`: no path through branches returns to a fork it left. The item named is a fork on the loop that the request changed, when there is one: the fork whose branch was pointed back.
4. `world-undecided`: a world fork has `chosen` and `recommended` equal to `null`.
5. `premortem`: a decided irreversible fork has a `premortem` that is not blank (whitespace alone is none).

## The log

One JSON object per line, appended, each line ending with a newline, never rewritten:

```json
{
  "formatVersion": 1,
  "v": 43,
  "at": "2026-11-25T18:04:11.402Z",
  "actor": "user",
  "key": "9f1c…",
  "hash": "sha256:…",
  "base": 41,
  "ops": [{ "type": "decide", "fork": "f1", "branch": 1 }],
  "patch": [{ "path": "f1.chosen", "from": null, "to": 1 }],
  "kept": []
}
```

- `formatVersion` is the format the entry was written in, so a log read without its snapshot says how to read it.
- `v` counts entries from 1, without gaps.
- `actor` is `user` or `agent:<session>`, set by the owner from the request's credential and the agent's session name, never from the request's body. Two agent sessions are two actors.
- `key` is the request's idempotency key and `hash` the SHA-256 of the canonical JSON (RFC 8785: sorted keys, no whitespace) of `{ base, head, ops }`, `head` being the `v` of the actor's own latest entry when it sent the request.
- `patch` lists every path the entry changed, in the order it changed them. A created item is `{ path: "<id>.$item", from: null, to: <item> }`, a deleted one the reverse.
- `kept` lists the paths an undo or a redo left alone. The stored entry is the whole answer a retry gets back.
- An undo entry's only operation is its `undo`, a redo entry's its `redo`. An entry whose only operation is `done` closes a round.

## Requests and operations

A request is `{ key, base, head, ops }`, applied entirely or not at all. `base` is the version of the subject the actor last saw, `head` the `v` of its own latest entry (0 if none); either one greater than the current version is refused with `invalid`. A request that nests more than 32 levels deep is refused as `malformed` before the rest of it is read.

| `type`    | Fields                 | Effect                                                                                                                                                          |
| --------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create`  | `id`, `item`           | adds an item; the id must be new, and a fork is created undecided (`chosen: null`)                                                                              |
| `delete`  | `id`                   | removes the item and, transitively, every note and danger attached to it or to anything removed with it; branches pointing to a removed item become empty ports |
| `set`     | `path`, `value`        | changes one field to a value of its type; not `$item`, `chosen` or a branch's `to`, and `kind` only between `note` and `danger`                                 |
| `connect` | `fork`, `branch`, `to` | points a branch at an item, or empties it with `to: null`                                                                                                       |
| `decide`  | `fork`, `branch`       | sets `chosen` to the branch. Only the user decides                                                                                                              |
| `reopen`  | `fork`                 | sets `chosen` back to `null`. Only the user reopens                                                                                                             |
| `undo`    | `v`                    | reverts entry `v`, which must be on the actor's undo stack                                                                                                      |
| `redo`    | `v`                    | re-applies what undo entry `v` reverted; the undo entry `v` must be on the actor's redo stack                                                                   |
| `done`    | none                   | closes the user's round. Only the user sends it                                                                                                                 |

The engine implements every operation, `undo` and `redo` in `packages/engine/src/undo.ts` and the others in `packages/engine/src/operations.ts`; this table lists the fields of each [guard: scripts/guards/operations.ts].

The operations of a request apply in order, each on the subject the previous ones left, so a request may create an item and then set its text. The invariants are judged once, after the last one. A request is refused with `invalid` and a `reason`: `malformed` when its shape is wrong, with the `issues` found (`at`, where in the request, and `problem`); `base-ahead` or `head-ahead`; `unchanged` when its operations leave the subject as it was, even if each one changes something (a request that is only one `done` aside); one of `no-such-item`, `id-taken`, `created-decided`, `not-a-fork`, `not-settable`, `wrong-value`, with the index `op` of the operation; or an invariant's name.

An `undo` or a `redo` is alone in its request; one whose `v` is not on the right stack is refused with `not-on-stack`. `decide`, `reopen` and `done` from an agent are refused with `forbidden`.

A decision belongs to the user. While a fork is decided, an agent may not change, re-point, delete or replace anything in its decision context: the fork, every item reachable from it through branches, and every branch and label on the way. Nor may it change or delete a note or a danger attached to any of them. Such a request is refused with `forbidden` and `detail: { reason: "decided", fork }`; the agent can still attach new notes and dangers there, and the user can reopen the fork. The rule is judged on the subject as it stood before the request: the request is refused when its patch touches an item frozen then. So an agent may create a note on a decided fork and set its text in the same request. An agent's `decide`, `reopen` or `done` gets `detail: { reason: "user-only", op }`.

An accepted request also answers the warnings of the subject it leaves, which refuse nothing (`packages/engine/src/warnings.ts`): `same-target` (both branches lead to the same box), `empty-port`, `empty-label`, `duplicate-labels`, `unreachable-outcome` (no branch leads to it), `recommended-without-note` and `irreversible-without-danger` (nothing of that kind is attached to the fork), and `recommended-without-danger`, once per branch of a recommended fork whose box carries no danger, the recommended branch included, so a recommendation never shows one side's cost alone.

## Conflicts

The engine implements this section in `packages/engine/src/conflicts.ts`; the paths of the broken variants of `formal/Conflicts.tla` are replayed in its tests.

Each operation has a footprint: the items whose meaning it depends on, computed by the owner, never chosen by the client. The owner computes it twice, on the subject the actor saw and on the current subject, and the footprint is the union of both, so an item another actor removed since `base` still counts. The subject the actor saw is the subject at the request's `base` with the actor's own entries since: the page draws each gesture at once and sends it with the `base` it had then, so a decision may follow, from an older `base`, a gesture of the user's that attached a note or a danger to what it decides. An item missing from one of the two adds nothing from that one. So a footprint also shrinks: an item the actor's own entries took out of reach since `base` (a branch re-pointed away, a note moved elsewhere), and that is still out of reach now, counts in neither, and another actor's change to it does not conflict. A request whose `base` is older than that of one of the actor's own entries since is still judged with that entry, so it can get `conflict` for a change that entry was made after seeing (a decision sent from a `base` before an item existed, after a `connect` to that item); the page never sends one, since each gesture's `base` is at least the one before it. In a request of several operations, each one's footprint is computed on both subjects as the operations before it in the request left them, so a decision is judged on what a `connect` before it reaches.

| Operation                    | Footprint                                                                                                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create X`                   | the item X attaches to, if any                                                                                                                                   |
| `delete X`                   | X, everything its cascade removes, and every fork with a branch to any of them                                                                                   |
| `set title`, `set framing.*` | that path                                                                                                                                                        |
| `set X.p`                    | nothing if p is `at` or `size`; else X, the item X attaches to if X is a note or a danger (before and after a change of `on`), and every fork with a branch to X |
| `connect F b T`              | F, T, the item the branch pointed to before, and every fork with a branch to F                                                                                   |
| `decide F b`                 | F, every item reachable from F through branches, and every note and danger attached to any of them: what the user saw to decide                                  |
| `reopen F`                   | F: a reopening lands no decision, so it depends on nothing else                                                                                                  |
| `undo`, `redo`               | two checks, below                                                                                                                                                |
| `done`                       | nothing                                                                                                                                                          |

An undo or a redo is judged as its inverse sent as a request (undo as a concurrent inverse, in Sun's _Undo as Concurrent Inverse in Group Editors_), in two checks:

1. What it takes back: the inverse of the patch it reverts, read newest change first as operations: a created item deleted, a deleted item created again, a branch connected back, any other path set back, `chosen` aside. Its footprint, computed on the subject after the reverted entry with the actor's own entries since and on the current subject, plus the item of each path of that patch but `at` and `size`, is checked against the entries other actors wrote after the reverted entry. So an undo never lands on an item someone changed after the change it takes back, the undo of a `connect` counts the box it points the branch back to, the undo of a note's creation does not depend on the fork the note is on, and the undo of a drag is never blocked by an edit of the boxes it moved.
2. The decision it writes: each fork whose `chosen` it puts a branch back in, or that it brings back decided, counts as a `decide` of that fork in a request from the undo's `base`. So the undo of a decision, which puts back `null`, is never blocked by a note or a danger an agent attached to the decided context since, and an undo or a redo that puts a decision back lands only on the context and the dangers the user saw, as a `decide` from that `base` would.

Before applying a request, the owner looks at the entries written after `base` by any **other** actor (for `undo` and `redo`, as the two checks say). If one of them changed an item in the request's footprint (any path other than `at` and `size`), the request is refused with `conflict` and `detail: { item, v, actor }`: the item (or `title`, `framing.*`), the entry that changed it and that entry's actor. An actor's own entries never conflict with it, so the page sends the user's gestures one at a time, in the order they were made, each with the `base` the user saw when making it, and its own earlier entries never conflict with it. An undo or a redo that puts a decision back therefore never lands on a branch someone re-pointed since.

## Idempotency

- The key is chosen by the client. The CLI's default key is the SHA-256 of the slug, the session and the canonical `{ base, head, ops }`, and the CLI's `head` is the `v` of the session's latest entry up to `base`: what it had seen of its own work when it read version `base`. A retry after a lost answer has the same `base`, so the same `head`, and is one request; the same change sent again from a later `base`, after the agent committed anything, has a new `head`, so it is a new one.
- A key already in the log, from the same actor with the same `hash`, returns the stored entry, marked `replayed: true`, without appending. Its `warnings` describe the subject now, not the subject the entry left: they advise the actor's next step, so the log stores none.
- A key already in the log from another actor, or with a different `hash`, is refused with `key-reused`: a retry never hands an actor someone else's entry, and never skips the checks of its own actor.
- A refused request stores nothing, so the same key can be retried once the cause is fixed.

## Undo and redo

The engine implements this section in `packages/engine/src/undo.ts` and `evaluate.ts`; the paths of the broken variants of `formal/UndoRedo.tla` are replayed in its tests, and its invariants are properties of `properties.test.ts`.

Each actor has an undo stack of entries and a redo stack of undo entries, derived by replaying its own entries in order: a new entry (other than `done`) goes on the undo stack and empties the redo stack; an undo entry takes its target off the undo stack and goes on the redo stack; a redo entry takes its undo entry off the redo stack and puts the original entry back on the undo stack.

- `undo v` reverts the patch of entry `v`, newest change first: each path goes back to `from` only where it still holds `to` and no entry of another actor wrote it after `v`, positions included. The paths it leaves alone are listed in `kept`.
- `redo v` reverts the patch of undo entry `v`, which holds only what the undo actually reverted, newest change first, again only where each path still holds the undo's `to` and no entry of another actor wrote it after `v`.
- If nothing would change, the request is refused with `nothing-to-undo`; if the result breaks an invariant, with `cannot-undo` and the invariant. Neither writes an entry, and the client tries the next entry down the stack, so one stuck entry never blocks the rest.
- An undo or a redo refused with `conflict`, or an agent's with `forbidden`, writes nothing either, and its entry stays on the stack. Conflicts are checked first, so an entry that is both in conflict and stuck answers `conflict`. The client tries no other entry on that keystroke: it says which item another actor changed and who, and shows that item, or says it was deleted. The next undo, or redo, skips the refused entry and tries the one below it, so an older entry is never reverted before the user is told why the newer one was not, and one blocked entry never blocks the rest.

## Rounds and the report

- A round is the entries after one `done` up to and including the next. The agent keeps the `v` of the last `done` it handled, its cursor, which starts at 0.
- `aplat wait <slug> --after <cursor>` returns at once if a `done` exists after the cursor, else when the user clicks "Done". It prints that `done`'s `v`, the agent's next cursor.
- `aplat report <slug> --round <v>` describes what the user did in the round that ends at `done` `v` (another `v` is refused with `not-a-round`): `{ round, decisions, changes, removed }`. It counts only what the user's entries still do at the end of the round: an undo or a redo of an entry of the same round cancels that entry, a redo of that undo brings the entry back, and an undo or a redo of an entry of an earlier round counts as any other entry (`standing` in `packages/engine/src/report.ts`). So a box the user deleted and brought back with an undo is in none of the three lists, and one deleted, undone and redone, or deleted again, is removed once.
  - `decisions`: every fork whose `chosen` the user wrote, a fork the user created in the round included, as it stands at the end of the round: `{ fork, chosen, label }`. A fork deleted by then is left out; its deletion is in `removed`.
  - `changes`: every path the user wrote, `at` and `size` aside, as `{ path, found, left, now }`: the value the user found at their first write in the round, the value they left, and `now` when someone changed it since. A path appears even when the user put back the value it had before another actor's edit. It is left out only when every write the user made to it in the round was undone, or when it belongs to an item the user created and deleted in the same round. A write to a field of an item whose `$item` the user wrote in the round counts as a write to that `$item`, so a created item appears once, as it was left. A position carries no meaning ("The snapshot"), so a box the user moved or resized is no change, in the JSON or in the Markdown.
  - `removed`: every item the user deleted, with what its cascade took: `{ id, cascade }`. An undo or a redo of an entry of an earlier round has no cascade: each item it removed is listed alone.
- `aplat report <slug> --round <v> --markdown` prints the same report as a page the user may keep or commit: its decisions, changes and removals, then a `## Graph` section, a Mermaid flowchart (GitHub renders Mermaid) of the forks and outcomes as the subject stands now. A user fork is a rectangle, a world fork a circle, an outcome a stadium; each branch carries its label, the chosen one drawn thick; a rejected box (`rejected` in `packages/engine/src/graph.ts`) is hollow with a dashed grey border, so it recedes in GitHub's light and dark themes alike. Every text is quoted, with each character that Mermaid would read as syntax written as its entity code (`"` as `#34;`), and an empty text as a blank, since Mermaid refuses `""`.
- Who created an item, which the page shows on each note and danger: the actor of the latest entry that wrote its `$item` from absent (`createdBy` in `packages/engine/src/report.ts`). An item deleted and created again takes its later creator, so an undo that brings an item back makes the undoing actor its creator.
- What agents changed, the page's panel: one row per item, `title` or framing field an agent wrote since the user's last `done`, in the order of its latest agent write, with that entry's `actor` and `v` (`agentChanges` in `packages/engine/src/report.ts`). A row is `created` when an agent created the item since that `done`, `deleted` with the item's `text` when an agent removed an item that did, else `changed` with the item `fields` agents wrote. A change of `at` or `size` alone is no change, and the user's own writes are not listed, nor an item the user deleted or one created and deleted since. Before the first `done` the list is empty, since the whole subject is new.
- What is new, which the page marks "New": every item an agent created or changed since the user's last `done`, and that still exists: the targets `agentChanges` lists, but for the deleted ones (`newSinceDone` in `packages/engine/src/report.ts`).

## Commit protocol

The CLI implements this section, "The log" and "Idempotency" in `packages/cli/src/store.ts`. Its tests kill the real command between the steps, one crash per broken variant of `formal/CommitProtocol.tla` that a crash shows (`crash.test.ts`), and drive the owner against a model of these promises (`owner.test.ts`), where `key-ignores-actor` and `write-after-failed-cut` are replayed as requests; `server.test.ts` replays `close-in-flight` over HTTP.

The owner (the server, or `aplat apply` when no server runs) handles one request at a time:

1. Authenticate; parse and validate the request. The owner parses every request in one place, whether `aplat apply` or `POST /ops` sent it.
2. Look up `key` in the log.
3. Check conflicts against `base`.
4. Apply the operations to a copy of the subject and check the invariants. On any refusal, discard the copy and write nothing.
5. Append the entry to `<slug>/log.jsonl` and flush it to disk. If the write fails, cut the file back to its length before the write, discard the copy, and answer `io`: the subject and the log stay what they were. If cutting back fails too, the log may end in a partial line that the next entry would be glued to: the owner writes nothing more and answers `io` to every request until it restarts, and the next start cuts the line ("On start", step 2).
6. Replace the subject with the copy, answer, and push the entry to every connected page.
7. Write `<slug>/subject.json` to a temporary file, flush it, and rename it over the old one. This step may lag; it never decides anything: if it fails, the request stands, the temporary file is removed, the owner says so on stderr and in `<slug>/requests.jsonl`, and the next write catches the snapshot up.

On start the owner:

1. Opens `lock` and takes `flock(LOCK_EX | LOCK_NB)` on it. The kernel holds this lock for the life of the process and releases it however the process ends, in any PID namespace; there is nothing to clean up. If the lock is held, an owner already runs: the CLI talks to it through `<slug>/server.json` once a probe, `GET /subject` with the agent token, answers `{ slug, version, subject }` within a second. While no server answers so (another `aplat apply` holds the lock for one call, a server starts or stops, or `<slug>/server.json` is stale and its port refuses, hangs or answers something else), the CLI retries for two seconds (`APLAT_LOCK_WAIT_MS` changes the wait), then answers `locked`. It sends nothing else to a port that failed the probe, and an answer of a probed server that no route gives is `internal`, as is an answer the subject's files belie: an entry `<slug>/log.jsonl` lacks, a Done at a `v` where the log holds no `done`, or `closed` while `<slug>/server.json` still names that server. A program on a dead owner's port cannot fake a commit, a Done or a close. An owner that takes the lock removes the `<slug>/server.json` and `<slug>/open.html` a dead server left.
2. Cuts `<slug>/log.jsonl` after its last newline: a partial last line is a write that crashed before step 5 finished, so it was never answered.
3. Reads `<slug>/subject.json`. If it is missing or not valid JSON, it is rebuilt from the log. If it is valid but its `version` is past the log's last entry, or replaying the log up to its `version` gives something else, it was edited outside aplat: the owner refuses to start with `edited` and prints the paths that differ.
4. Replays the entries after the snapshot's `version`.

A complete log line that is not the entry its position numbers was edited outside aplat too: the owner refuses to start with `edited` and the line.

The owner appends one line per request it handles, answered or refused, to `<slug>/requests.jsonl`: `{ at, actor, key, base, ops, v, replayed, ms }` for an entry, `error` in place of `v` and `replayed` for a refusal, `ops` holding the operations' types; a request too malformed to read has only `at`, `actor`, `error` and `ms`; a snapshot that step 7 could not write leaves `{ at, snapshot }`, `snapshot` saying why. It never reads the file back: the file says after the fact why a request was refused. If the line cannot be written, the request stands and the owner says so on stderr. An unexpected error writes its stack to `<slug>/crash-<time>.txt` (to the system's temporary folder outside any subject), and the CLI answers `internal` with the file in `detail`. Nothing leaves the machine.

## The server

`aplat open <slug>` starts the owner on `127.0.0.1`, on a free port, writes `<slug>/server.json` with two random tokens, and prints the page's URL with the page token in its fragment: `http://127.0.0.1:<port>/#token=<pageToken>`. When it starts the owner, it also opens the page in the browser where there is one (`xdg-open` on Linux with a display, `open` on macOS), unless `APLAT_NO_BROWSER` is set. Any local user can read a process's arguments, so the opener never gets the URL: it gets `<slug>/open.html`, mode 0600, which leads the browser to the URL, and goes with `<slug>/server.json`. Running it again while the owner runs prints the same URL. It runs the owner as `aplat serve <slug>` in the background; that command is internal to `aplat open`, so it is in neither the usage nor the CLI table.

`packages/cli/src/server.ts` implements this section; `server.test.ts` checks each rule over HTTP, and `session.test.ts` plays a whole round through the CLI and a page.

What the tokens protect: they keep the agent's tools from acting as the user by mistake, since the CLI only ever sends the agent token. They do not stop a hostile process running as the same OS user, which could read any file and the browser's storage; the agent relays the URL, so it sees the page token. The agent is trusted to cooperate.

- The page reads the token from the fragment, which browsers never send to the server, keeps it in `sessionStorage` (scoped to this origin, port included, so no other local server ever receives it) and sends it as `Authorization: Bearer <pageToken>`; the server events are read with `fetch`, which can send that header. The page token makes the actor `user`; the agent token makes it `agent:<session>`, with the session named in `X-Aplat-Session`. A restarted owner has new tokens and a new port: the user opens the URL `aplat open` prints again.
- The page sends the user's gestures one at a time, in the order they were made, each after the answer to the one before. A gesture the owner leaves unanswered for 10 seconds counts as out of reach and is sent again with the same key. When the owner answers 401, or stays out of reach through five retries, the page stops for good: it says to run `aplat open` again, lists the gestures the owner never confirmed, and takes no more.
- `GET /` and the page's assets are served to anyone who passes the `Host` check: they hold no subject data. Every other route requires one of the two tokens.
- `Host` must be `127.0.0.1:<port>` or `localhost:<port>`; a present `Origin` must be `http://` followed by that same `Host`.
- Request bodies are `application/json`, at most 1 MB. Routes held open (`/events`, `/done`) disable the server's idle timeout, and `aplat wait` disables its HTTP client's own, so only `--timeout` ends a wait.
- Once `POST /close` runs, every request is refused with `no-owner` and writes nothing, a `POST /ops` whose body was still arriving included.
- Every answer that is not a success is `{ error, detail, hint }`, as the CLI prints it [guard: scripts/guards/errors.ts]: 401 `forbidden` without a valid token, 403 `forbidden` when `Host` or `Origin` fails, 404 `usage` for no such route, 400 `invalid` for a malformed request, 413 `invalid` (`reason: too-large`) for a body over 1 MB, 409 for any other refusal of `POST /ops`, 503 `no-owner` once the owner closes, and 500 `internal` when the server fails.

| Route                   | Answer                                                                                                                                                                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /subject`          | `{ slug, version, subject }`                                                                                                                                                                               |
| `POST /ops`             | the entry as `aplat apply` prints it, `warnings` included, or the refusal                                                                                                                                  |
| `GET /events?after=<v>` | server-sent events, one per entry with a greater `v`                                                                                                                                                       |
| `GET /done?after=<v>`   | held open until a `done` entry with a greater `v` exists, then `{ done: <v> }`                                                                                                                             |
| `POST /close`           | `{ closed: true }`: the owner writes the snapshot, removes `<slug>/server.json` and `<slug>/open.html`, frees the lock, and exits; a snapshot it could not write stops none of it, and `snapshot` says why |

## The CLI

`packages/cli/src/main.ts` implements this section; `packages/cli/src/cli.test.ts` runs it as an agent does. The commands of the table below, of `packages/cli/src/commands.ts` and of the aplat skill (`plugin/skills/aplat/`) are the same [guard: scripts/guards/cli-surface.ts].

Every command but `report --markdown` and `report --adr` prints one JSON object on stdout and nothing else. That output is a public interface: it changes only with a test that shows the new form. The agent's session is `--session <name>`, else `APLAT_SESSION`, else `CLAUDE_CODE_SESSION_ID`, else `CODEX_SESSION_ID`, else `default`.

| Command                                                                   | Prints                                                                                                                                                                                           | Exit            |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| `aplat new <slug> [--title <t>]`                                          | `{ slug, path, version }`; the title is the log's first entry                                                                                                                                    | 0, 2            |
| `aplat show <slug>`                                                       | `{ version, subject, lastDone }`, read from the files; `lastDone` is the `v` of the last `done`, 0 if none                                                                                       | 0, 2, 3         |
| `aplat validate <slug>`                                                   | `{ version }` once the log replays to the snapshot and every invariant holds                                                                                                                     | 0, 2, 3         |
| `aplat open <slug> [--port <p>]`                                          | `{ url, port }`, starting the owner in the background (on `--port` or `APLAT_PORT`, else an ephemeral port) and opening the page, or pointing at the one already running                         | 0, 2, 3         |
| `aplat apply <slug> <ops.json \| -> --base <v> [--key <k>]`               | the entry, `replayed: true` on a retry, and the engine's `warnings` on the subject it leaves, through the owner if one runs; `<ops.json>` is a JSON array of operations, `-` reads it from stdin | 0, 2, 3         |
| `aplat wait <slug> --after <cursor> [--timeout <s>]`                      | `{ done }`; without `--timeout` it waits as long as the user takes, and it answers `no-owner` (exit 4) when no owner runs or the owner stops                                                     | 0, 2, 3, 4, 124 |
| `aplat report <slug> --round <v> [--markdown \| --adr] [--lang <en\|fr>]` | the report, its Markdown with `--markdown`, or a whole-subject ADR with `--adr` (in `en` or `fr`)                                                                                                | 0, 2, 3         |
| `aplat close <slug>`                                                      | `{ closed: true }`, with `snapshot` saying why when the owner could not write the snapshot                                                                                                       | 0, 2, 3, 4      |
| `aplat demo [--port <p>]`                                                 | `{ slug, url, port }`, creating and opening the interactive sample subject                                                                                                                       | 0, 2            |
| `aplat install-skill [--dir <path>]`                                      | `{ installed, skipped }`, installing `aplat/SKILL.md` for your agents                                                                                                                            | 0               |
| `aplat schema`                                                            | the JSON Schema (draft 2020-12) of the array of operations `apply` reads                                                                                                                         | 0               |
| `aplat --version`                                                         | `{ version }`, the version of aplat; the skill names the lowest it works with                                                                                                                    | 0               |

A command that succeeds exits 0. Every other answer is `{ error, detail, hint }`, `hint` being one sentence that names the fix, and exits with the code of its `error`. The Exit column of the command table lists the exits of the errors each command answers (`ANSWERS` in `packages/cli/src/errors.ts`), leaving out 1: any command may answer `usage` or `internal`. The table below lists every `error` the CLI answers [guard: scripts/guards/errors.ts]:

| Error             | Exit | When                                                                                                           |
| ----------------- | ---- | -------------------------------------------------------------------------------------------------------------- |
| `usage`           | 1    | the command line is wrong                                                                                      |
| `internal`        | 1    | aplat failed unexpectedly (`detail.file` holds the stack), or a program posing as the owner answered           |
| `conflict`        | 2    | another actor changed the request's footprint since `base` ("Conflicts")                                       |
| `key-reused`      | 2    | the key committed other operations, or another actor's ("Idempotency")                                         |
| `invalid`         | 2    | the request's shape, a version, an operation or an invariant ("Requests and operations")                       |
| `forbidden`       | 2    | an operation of the user's, or a change to a decided fork's context                                            |
| `not-on-stack`    | 2    | an `undo` or a `redo` of an entry off the actor's stack                                                        |
| `nothing-to-undo` | 2    | an undo or a redo that would change nothing                                                                    |
| `cannot-undo`     | 2    | an undo or a redo that would break an invariant                                                                |
| `not-a-round`     | 2    | `report --round` names no `done`                                                                               |
| `exists`          | 2    | `new` on a slug that already has a subject                                                                     |
| `locked`          | 2    | another command held the subject past the wait                                                                 |
| `edited`          | 2    | the log or the snapshot was edited outside aplat ("On start")                                                  |
| `io`              | 2    | the append failed and was cut back, or the owner stopped writing ("Commit protocol")                           |
| `sandboxed`       | 2    | Claude Code's sandbox refused a write to the subjects' folder, or holds `open` ("Under Claude Code's sandbox") |
| `no-such-subject` | 3    | the slug has no subject                                                                                        |
| `no-owner`        | 4    | no owner answers: none started, or it stopped                                                                  |
| `timeout`         | 124  | `wait --timeout` ran out                                                                                       |

### Under Claude Code's sandbox

Claude Code's sandbox lets a command write only its working directory and, on Linux, gives it a network of its own: a server started there answers nobody outside it. So, under the sandbox, `new` outside a repository cannot write `~/.aplat`, and `open` would print the URL of a canvas the user cannot reach. The sandbox sets `SANDBOX_RUNTIME=1` in each command it holds, and leaves it out of a command it lets out (measured on Claude Code 2.1.326; its docs name no such variable). With it set, `open` answers `sandboxed` before it starts anything, and so does any command whose write to the subjects' folder fails with `EROFS`, `EACCES` or `EPERM`.

The hint names the fix, `"sandbox": {"excludedCommands": ["aplat *"]}` in the user's Claude Code settings. Claude Code matches the text of the call, so the entry names `aplat` as the skill types it: an entry with aplat's absolute path leaves `aplat new` in the sandbox. The command it lets out goes through the regular permission flow, as a sandboxed one does since Claude Code 2.1.324; `Bash(aplat *)` in `permissions.allow` spares the prompts.
