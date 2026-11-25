# The subject format

Load when: reading or writing a subject's files, adding an operation, or changing the CLI's or the server's protocol. Why it is shaped this way: [ADR 0001](adr/0001-one-owner-and-a-log.md). Words: [GLOSSARY.md](../GLOSSARY.md).

## Where a subject lives

A subject is a folder named by its slug (`[a-z0-9-]+`) under `<root>/.aplat/`:

- Inside a git repository, `<root>` is the repository's main checkout: the parent of `git rev-parse --path-format=absolute --git-common-dir`. Every worktree of a repository, Claude Code's included, therefore opens the same subjects.
- Outside any repository, `<root>` is the home directory, and slugs form one namespace for the whole machine.

`.aplat/` is working state, not history: aplat writes `.aplat/.gitignore` containing `*`, so branches never carry a log and never conflict on it. What a subject decided is kept by exporting its report (`aplat report --markdown`), which a project may commit.

```
.aplat/<slug>/
  log.jsonl      the record: one committed entry per line
  subject.json   the snapshot: the subject after entry `version`
  server.json    the running owner: { pid, pidStart, port, pageToken, agentToken }, mode 0600
  lock           the owning process: { pid, pidStart }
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

- The empty subject is `{ formatVersion: 1, version: 0, title: "", framing: { destination: "", given: [], excluded: [], later: [] }, items: {} }`. Replaying the log from it gives the snapshot exactly. `formatVersion` changes only with a breaking change, and each bump ships one pure `upgrade` function tested against a saved file.
- Every field of every kind is always written; an unset value is `null`. Item ids are chosen by the creating actor and unique within the subject.
- A fork has two branches. `to` is an item id or `null` (an empty port). `decidedBy` is `user` (drawn as a square) or `world` (a circle). `chosen` and `recommended` are a branch index or `null`.
- Positions (`at`, `size`) are data: only the user's gestures or an explicit tidy change them.

### Paths

A path names one field: `title`, `framing.destination`, `framing.given`, `<id>.text`, `<id>.branches.0.label`, `<id>.branches.1.to`, `<id>.chosen`, `<id>.at`… The whole item is `<id>.$item`. Patches and conflicts speak in paths, so two edits to different branches of one fork never touch the same path.

### Invariants

Checked after a request's operations are applied, before anything is written. A request that breaks one is refused with `invalid` and the invariant's name:

1. `two-branches`: a fork has exactly two branches.
2. `no-dangling`: every `to` and every `on` names an existing item.
3. `no-cycle`: no path through branches returns to a fork it left.
4. `world-undecided`: a world fork has `chosen` and `recommended` equal to `null`.
5. `premortem`: a decided irreversible fork has a non-empty `premortem`.

## The log

One JSON object per line, appended, each line ending with a newline, never rewritten:

```json
{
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

- `v` counts entries from 1, without gaps. `actor` is `user` or `agent`, set by the owner from the request's credential, never from its body.
- `key` is the request's idempotency key and `hash` the SHA-256 of the canonical JSON (RFC 8785: sorted keys, no whitespace) of `{ base, ops }`.
- `patch` lists every path the entry changed, in the order it changed them. A created item is `{ path: "<id>.$item", from: null, to: <item> }`, a deleted one the reverse.
- `kept` lists the paths an undo or a redo left alone (see Undo and redo). The stored entry is the whole answer a retry gets back.
- An undo entry carries `undoes: <v>`, a redo entry `redoes: <v>`. An entry whose only operation is `done` closes a round.

## Requests and operations

A request is `{ key, base, ops }`, applied entirely or not at all. `base` is the version of the subject the actor last saw.

| `type`    | Fields                 | Effect                                                                                                                                                          |
| --------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create`  | `item` (with its `id`) | adds an item; the id must be new                                                                                                                                |
| `delete`  | `id`                   | removes the item and, transitively, every note and danger attached to it or to anything removed with it; branches pointing to a removed item become empty ports |
| `set`     | `path`, `value`        | changes one field (not `$item`, not `chosen`, not a branch's `to`)                                                                                              |
| `connect` | `fork`, `branch`, `to` | points a branch at an item, or empties it with `to: null`                                                                                                       |
| `decide`  | `fork`, `branch`       | sets `chosen`; `branch: null` reopens the fork                                                                                                                  |
| `undo`    | `v`                    | reverts entry `v` of the same actor                                                                                                                             |
| `redo`    | `v`                    | re-applies the undo entry `v` of the same actor                                                                                                                 |
| `done`    | none                   | closes the user's round; only the page's credential may send it                                                                                                 |

## Conflicts

Each operation depends on a set of paths, computed by the owner, not chosen by the client:

| Operation       | Depends on                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| `create`        | nothing                                                                                                          |
| `delete X`      | every path of X, of everything its cascade removes, and of every branch pointing to them                         |
| `set X.p`       | `X.p`; on a fork, `decidedBy`, `irreversible` and `premortem` also depend on `X.chosen`                          |
| `connect F b T` | `F.branches.b.to`, `F.chosen`, every path of T                                                                   |
| `decide F b`    | every path of F, and every path of every item reachable from F through its branches (what the projection showed) |
| `undo`, `redo`  | the paths of the entry they revert                                                                               |
| `done`          | nothing                                                                                                          |

Before applying a request, the owner looks at the entries written after `base` by the **other** actor. If one of them changed a path the request depends on, the request is refused with `conflict`, naming the path, its value at `base` and its value now. An actor's own entries never conflict with it, so the page can send gestures one after another without waiting.

## Idempotency

- The key is chosen by the client. The CLI's default key is the SHA-256 of the slug and the canonical `{ base, ops }`, so running the same `aplat apply` twice is recognised as one request.
- A key already in the log with the same `hash` returns the stored entry, marked `replayed: true`, without appending.
- A key already in the log with a different `hash` is refused with `key-reused`.
- A refused request stores nothing, so the same key can be retried once the cause is fixed.

## Undo and redo

Each actor has an undo stack and a redo stack, derived by replaying its own entries in order: a new entry (other than `done`) goes on the undo stack and empties the redo stack; an undo entry moves its target from the undo stack to the redo stack; a redo entry moves it back.

- `undo v` reverts the patch of entry `v` newest change first: each path goes back to `from` only where it still holds `to`. Paths the other actor changed since are left as they are and listed in `kept`.
- `redo v` re-applies the patch of the entry undone by `v`, oldest change first, only where each path still holds `from`.
- If nothing would change, the request is refused with `nothing-to-undo`; if the result breaks an invariant, with `cannot-undo` and the invariant. Neither writes an entry, and the client tries the next entry down the stack, so one stuck entry never blocks the rest.

## Rounds and the report

- A round is the entries after one `done` up to and including the next. The agent keeps the `v` of the last `done` it handled, its cursor, which starts at 0.
- `aplat wait <slug> --after <cursor>` returns at once if a `done` exists after the cursor, else when the user clicks "Done". It prints that `done`'s `v`, the agent's next cursor.
- `aplat report <slug> --round <v>` describes the round that ends at `done` `v`, as the net change the user made: for each path, its value before the round and after it; undone changes cancel out and do not appear. Deletions list what their cascade removed under them. Decisions are listed first, as they stand at the end of the round.

## Commit protocol

The owner (the server, or `aplat apply` when no server runs) handles one request at a time:

1. Authenticate; parse and validate the request.
2. Look up `key` in the log.
3. Check conflicts against `base`.
4. Apply the operations to a copy of the subject and check the invariants. On any refusal, discard the copy and write nothing.
5. Append the entry to `<slug>/log.jsonl` and flush it to disk. If the write fails, discard the copy and answer `io`: the subject in memory stays what the log says.
6. Replace the subject with the copy, answer, and push the entry to every connected page.
7. Write `<slug>/subject.json` to a temporary file, flush it, and rename it over the old one. This step may lag; it never decides anything.

On start the owner:

1. Takes the lock: create `lock` exclusively. If it exists and its holder is gone (no process with that `pid`, or one whose start time is not `pidStart`), rename it to `lock.stale` (only one taker wins the rename) and create it again.
2. Cuts `<slug>/log.jsonl` after its last newline: a partial last line is a write that crashed before step 5 finished, so it was never answered.
3. Reads `<slug>/subject.json`. If it is missing or not valid JSON, it is rebuilt from the log. If it is valid but replaying the log up to its `version` gives something else, it was edited outside aplat: the owner refuses to start and prints the paths that differ.
4. Replays the entries after the snapshot's `version`.

## The server

`aplat open <slug>` starts the owner on `127.0.0.1`, on a free port, and writes `<slug>/server.json` with two random tokens: the page token, which reaches the page through the URL fragment and makes the actor `user`, and the agent token, which only the CLI reads and which makes the actor `agent`.

- `GET /` and the page's assets are served to anyone who passes the `Host` check: they hold no subject data.
- Every other route requires `Authorization: Bearer <token>`. `GET /events` takes the page token as `?token=`, because a browser's `EventSource` cannot set headers.
- `Host` must be `127.0.0.1:<port>` or `localhost:<port>`; a present `Origin` must be `http://` followed by that same `Host`.
- Request bodies are `application/json`, at most 1 MB.

| Route                   | Answer                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| `GET /subject`          | `{ version, subject }`                                                                       |
| `POST /ops`             | the entry, or `{ error, detail }`                                                            |
| `GET /events?after=<v>` | server-sent events, one per entry with a greater `v`                                         |
| `GET /done?after=<v>`   | held open until a `done` entry with a greater `v` exists, then its `v`                       |
| `POST /close`           | the owner flushes, writes the snapshot, removes `<slug>/server.json` and the lock, and exits |

## The CLI

Every command prints one JSON object on stdout and nothing else. That output is a public interface: it changes only with a test that shows the new form.

| Command                                                | Prints                                                                                        | Exit             |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ---------------- |
| `aplat new <slug> [--title <t>]`                       | `{ slug, path }`; the title is the log's first entry, by the agent                            | 0, or 2 `exists` |
| `aplat show <slug>`                                    | `{ version, subject }`, through the owner if one runs                                         | 0, 3             |
| `aplat validate <slug>`                                | `{ version }` once the log replays to the snapshot and every invariant holds                  | 0, 2             |
| `aplat open <slug>`                                    | `{ url, port }`, starting the owner in the background, or pointing at the one already running | 0, 3             |
| `aplat apply <slug> <ops.json> --base <v> [--key <k>]` | the entry, sent as the agent to the owner, or applied behind the lock when none runs          | 0, 2, 3, 4       |
| `aplat wait <slug> --after <cursor> [--timeout <s>]`   | `{ done }`                                                                                    | 0, 3, 4, 124     |
| `aplat report <slug> --round <v> [--markdown]`         | the report, or its Markdown with `--markdown`                                                 | 0, 2, 3          |
| `aplat close <slug>`                                   | `{ closed: true }`                                                                            | 0, 3             |

Exit codes: 0 success; 1 usage error; 2 refused, with `{ error, detail }` where `error` is one of `conflict`, `key-reused`, `invalid`, `nothing-to-undo`, `cannot-undo`, `exists`, `io`; 3 no such subject; 4 the owner stopped answering; 124 `wait` timed out.
