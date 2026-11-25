# The subject format

Load when: reading or writing a subject's files, adding an operation, or changing the CLI's or the server's protocol. Why it is shaped this way: [ADR 0001](adr/0001-one-owner-and-a-log.md). Words: [GLOSSARY.md](../GLOSSARY.md).

## Where a subject lives

A subject is a folder named by its slug (`[a-z0-9-]+`):

- Inside a git repository: `<git-common-dir>/aplat/<slug>/`, where `<git-common-dir>` is `git rev-parse --path-format=absolute --git-common-dir`. Every worktree of the repository, Claude Code's included, opens the same subjects; nothing there is ever committed, and `git clean` never touches it.
- Outside any repository: `~/.aplat/<slug>/`, one namespace for the whole machine.

A subject's files are working state. What a subject decided is kept by exporting its report (`aplat report --markdown`), which a project may commit.

```
<slug>/
  log.jsonl      the record: one committed entry per line
  subject.json   the snapshot: the subject after entry `version`
  lock           held with flock(2) by the owning process for its whole life
  server.json    the running server: { pid, port, agentToken }, mode 0600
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
- Positions (`at`, `size`) are data: only the user's gestures or an explicit tidy change them. They carry no meaning, so they never cause a conflict.

### Paths

A path names one field: `title`, `framing.destination`, `<id>.text`, `<id>.branches.0.label`, `<id>.branches.1.to`, `<id>.chosen`, `<id>.at`… The whole item is `<id>.$item`. Patches speak in paths, so undoing one branch's change never touches the other branch.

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

- `v` counts entries from 1, without gaps.
- `actor` is `user` or `agent:<session>`, set by the owner from the request's credential and the agent's session name, never from the request's body. Two agent sessions are two actors.
- `key` is the request's idempotency key and `hash` the SHA-256 of the canonical JSON (RFC 8785: sorted keys, no whitespace) of `{ base, ops }`.
- `patch` lists every path the entry changed, in the order it changed them. A created item is `{ path: "<id>.$item", from: null, to: <item> }`, a deleted one the reverse.
- `kept` lists the paths an undo or a redo left alone. The stored entry is the whole answer a retry gets back.
- An undo entry carries `undoes: <v>`, a redo entry `redoes: <v>`. An entry whose only operation is `done` closes a round.

## Requests and operations

A request is `{ key, base, ops }`, applied entirely or not at all. `base` is the version of the subject the actor last saw; a `base` greater than the current version is refused with `invalid`.

| `type`    | Fields                 | Effect                                                                                                                                                          |
| --------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create`  | `item` (with its `id`) | adds an item; the id must be new                                                                                                                                |
| `delete`  | `id`                   | removes the item and, transitively, every note and danger attached to it or to anything removed with it; branches pointing to a removed item become empty ports |
| `set`     | `path`, `value`        | changes one field (not `$item`, not `chosen`, not a branch's `to`)                                                                                              |
| `connect` | `fork`, `branch`, `to` | points a branch at an item, or empties it with `to: null`                                                                                                       |
| `decide`  | `fork`, `branch`       | sets `chosen`; `branch: null` reopens the fork. Only the user decides                                                                                           |
| `undo`    | `v`                    | reverts entry `v`, which must be on the actor's undo stack                                                                                                      |
| `redo`    | `v`                    | re-applies what undo entry `v` reverted; `v` must be on the actor's redo stack                                                                                  |
| `done`    | none                   | closes the user's round. Only the user sends it                                                                                                                 |

An `undo` or a `redo` is alone in its request. `decide` and `done` from an agent are refused with `forbidden`.

## Conflicts

Each operation has a footprint: the items whose meaning it depends on, computed by the owner on the current subject, never chosen by the client.

| Operation       | Footprint                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `create X`      | the item X attaches to, if any                                                                                                  |
| `delete X`      | X, everything its cascade removes, and every fork with a branch to any of them                                                  |
| `set X.p`       | X, the item X attaches to if X is a note or a danger, and every fork with a branch to X                                         |
| `connect F b T` | F, T, the item the branch pointed to before, and every fork with a branch to F                                                  |
| `decide F b`    | F, every item reachable from F through branches, and every note and danger attached to any of them: what the user saw to decide |
| `undo`, `redo`  | the footprint of the operations of the entry they revert, computed now, and every item in its patch                             |
| `done`          | nothing                                                                                                                         |

Before applying a request, the owner looks at the entries written after `base` by any **other** actor. If one of them changed an item in the request's footprint (any path other than `at` and `size`), the request is refused with `conflict`, naming the item, the entry that changed it and that entry's actor. An actor's own entries never conflict with it, so the page can send gestures one after another without waiting. A fork's parents are in every footprint that touches the fork, so a stale agent cannot reword, relabel, re-point or delete what sits under a decision the user just took.

## Idempotency

- The key is chosen by the client. The CLI's default key is the SHA-256 of the slug and the canonical `{ base, ops }`: running the same `aplat apply` twice is one request. To repeat a change on purpose, the agent re-reads the subject and sends the new `base`, or passes another `--key`.
- A key already in the log with the same `hash` returns the stored entry, marked `replayed: true`, without appending.
- A key already in the log with a different `hash` is refused with `key-reused`.
- A refused request stores nothing, so the same key can be retried once the cause is fixed.

## Undo and redo

Each actor has an undo stack and a redo stack, derived by replaying its own entries in order: a new entry (other than `done`) goes on the undo stack and empties the redo stack; an undo entry moves its target to the redo stack; a redo entry moves it back to the undo stack.

- `undo v` reverts the patch of entry `v`, newest change first: each path goes back to `from` only where it still holds `to`. The paths it leaves alone are listed in `kept`.
- `redo v` reverts the patch of undo entry `v`, which holds only what the undo actually reverted, newest change first, again only where each path still holds the undo's `to`.
- If nothing would change, the request is refused with `nothing-to-undo`; if the result breaks an invariant, with `cannot-undo` and the invariant. Neither writes an entry, and the client tries the next entry down the stack, so one stuck entry never blocks the rest.

## Rounds and the report

- A round is the entries after one `done` up to and including the next. The agent keeps the `v` of the last `done` it handled, its cursor, which starts at 0.
- `aplat wait <slug> --after <cursor>` returns at once if a `done` exists after the cursor, else when the user clicks "Done". It prints that `done`'s `v`, the agent's next cursor.
- `aplat report <slug> --round <v>` describes what the user did in the round that ends at `done` `v`, path by path: the value just before the user's first change of the path in the round, the value the user left, and the current value when someone changed it since. A path the user left as they found it does not appear, so undone changes cancel out. A deletion lists what its cascade removed. Decisions come first.

## Commit protocol

The owner (the server, or `aplat apply` when no server runs) handles one request at a time:

1. Authenticate; parse and validate the request.
2. Look up `key` in the log.
3. Check conflicts against `base`.
4. Apply the operations to a copy of the subject and check the invariants. On any refusal, discard the copy and write nothing.
5. Append the entry to `<slug>/log.jsonl` and flush it to disk. If the write fails, cut the file back to its length before the write, discard the copy, and answer `io`: the subject and the log stay what they were.
6. Replace the subject with the copy, answer, and push the entry to every connected page.
7. Write `<slug>/subject.json` to a temporary file, flush it, and rename it over the old one. This step may lag; it never decides anything.

On start the owner:

1. Opens `lock` and takes `flock(LOCK_EX | LOCK_NB)` on it. The kernel holds this lock for the life of the process and releases it however the process ends, in any PID namespace; there is nothing to clean up. If the lock is held, an owner already runs: the CLI talks to it through `<slug>/server.json`, or answers `locked` when it has no server.
2. Cuts `<slug>/log.jsonl` after its last newline: a partial last line is a write that crashed before step 5 finished, so it was never answered.
3. Reads `<slug>/subject.json`. If it is missing or not valid JSON, it is rebuilt from the log. If it is valid but replaying the log up to its `version` gives something else, it was edited outside aplat: the owner refuses to start with `edited` and prints the paths that differ.
4. Replays the entries after the snapshot's `version`.

## The server

`aplat open <slug>` starts the owner on `127.0.0.1`, on a free port, writes `<slug>/server.json`, and prints the page's URL with a one-time code.

- The page's first request trades the code for a cookie (`HttpOnly`, `SameSite=Strict`) that makes the actor `user`; the code is burned. The agent token in `<slug>/server.json` makes the actor `agent:<session>`. A restarted owner forgets both: the agent reads the new `<slug>/server.json`, and the user opens the new URL.
- `GET /` and the page's assets are served to anyone who passes the `Host` check: they hold no subject data. Every other route requires the cookie or `Authorization: Bearer <agentToken>`, with `X-Aplat-Session: <session>`.
- `Host` must be `127.0.0.1:<port>` or `localhost:<port>`; a present `Origin` must be `http://` followed by that same `Host`.
- Request bodies are `application/json`, at most 1 MB. Routes held open (`/events`, `/done`) disable the server's idle timeout.

| Route                   | Answer                                                                          |
| ----------------------- | ------------------------------------------------------------------------------- |
| `GET /subject`          | `{ version, subject }`                                                          |
| `POST /ops`             | the entry, or `{ error, detail }`                                               |
| `GET /events?after=<v>` | server-sent events, one per entry with a greater `v`                            |
| `GET /done?after=<v>`   | held open until a `done` entry with a greater `v` exists, then its `v`          |
| `POST /close`           | the owner flushes, writes the snapshot, removes `<slug>/server.json`, and exits |

## The CLI

Every command but `report --markdown` prints one JSON object on stdout and nothing else. That output is a public interface: it changes only with a test that shows the new form. The agent names its session with `--session <name>` or `APLAT_SESSION`; the skill sets it.

| Command                                                | Prints                                                                                        | Exit         |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ------------ |
| `aplat new <slug> [--title <t>]`                       | `{ slug, path, version }`; the title is the log's first entry                                 | 0, 2         |
| `aplat show <slug>`                                    | `{ version, subject }`, through the owner if one runs                                         | 0, 3         |
| `aplat validate <slug>`                                | `{ version }` once the log replays to the snapshot and every invariant holds                  | 0, 2, 3      |
| `aplat open <slug>`                                    | `{ url, port }`, starting the owner in the background, or pointing at the one already running | 0, 2, 3      |
| `aplat apply <slug> <ops.json> --base <v> [--key <k>]` | the entry; `<ops.json>` is a JSON array of operations                                         | 0, 2, 3, 4   |
| `aplat wait <slug> --after <cursor> [--timeout <s>]`   | `{ done }`                                                                                    | 0, 3, 4, 124 |
| `aplat report <slug> --round <v> [--markdown]`         | the report, or its Markdown with `--markdown`                                                 | 0, 2, 3      |
| `aplat close <slug>`                                   | `{ closed: true }`                                                                            | 0, 3, 4      |

Exit codes: 0 success; 1 usage error; 2 refused, with `{ error, detail }` where `error` is one of `conflict`, `key-reused`, `invalid`, `forbidden`, `nothing-to-undo`, `cannot-undo`, `exists`, `locked`, `edited`, `io`; 3 no such subject; 4 no owner answers (none started, or it stopped); 124 `wait` timed out.
