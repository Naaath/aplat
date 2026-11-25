# The subject format

Load when: reading or writing a subject's files, adding an operation, or changing the CLI's or the server's protocol. Why it is shaped this way: [ADR 0001](adr/0001-one-owner-and-a-log.md). Words: [GLOSSARY.md](../GLOSSARY.md).

## Where a subject lives

A subject is a folder named by its slug (`[a-z0-9-]+`), under `.aplat/` at the root of the git repository that contains the current directory, else under `~/.aplat/`.

```
.aplat/
  .gitignore            written by aplat: server.json, lock
  <slug>/
    log.jsonl           the record: one committed entry per line
    subject.json        the snapshot: the subject after entry `version`
    server.json         the running server: { pid, port, token }, mode 0600
    lock                the process that owns the subject: { pid, startedAt }
```

`<slug>/log.jsonl` and `<slug>/subject.json` are meant to be committed with the project; `<slug>/server.json` and `lock` never are.

## The snapshot: `<slug>/subject.json`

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
    "n1": {
      "kind": "note",
      "text": "3 schools out of 4 ask for it (interviews, November)",
      "on": "f1",
      "at": { "x": 20, "y": 200 }
    },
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

- `version` is the `v` of the last log entry the snapshot includes. `formatVersion` changes only with a breaking change, and each bump ships one pure `upgrade` function tested against a saved file.
- Item ids are strings the creating actor chooses, unique within the subject.
- A fork has exactly two branches. `to` is an item id or `null` (an empty port). `decidedBy` is `user` (drawn as a square) or `world` (a circle): a world fork has `chosen` and `recommended` set to `null` and both branches stay live. `premortem` is required before an irreversible fork can be decided.
- Notes and dangers attach to an item with `on`, or stand free with `on: null`. Positions (`at`, `size`) are data: the user placed them, and only an explicit tidy moves them.
- Invariants, checked after every operation, before it is committed: no branch path forms a cycle; every `to` and every `on` names an existing item; a fork has two branches.

## The log: `<slug>/log.jsonl`

One JSON object per line, appended, never rewritten:

```json
{
  "v": 43,
  "at": "2026-11-25T18:04:11.402Z",
  "actor": "user",
  "key": "9f1c…",
  "hash": "sha256:…",
  "ops": [
    {
      "type": "decide",
      "fork": "f1",
      "branch": 1,
      "expect": [
        {
          "id": "f1",
          "field": "branches",
          "value": [
            { "label": "Yes", "to": "f2" },
            { "label": "No", "to": "o3" }
          ]
        }
      ]
    }
  ],
  "patch": [{ "id": "f1", "field": "chosen", "from": null, "to": 1 }]
}
```

- `v` counts entries from 1, without gaps. `actor` is `user` or `agent`. `key` is the request's idempotency key and `hash` the SHA-256 of its canonical `ops`.
- `patch` is what the entry changed, field by field: `{ id, field, from, to }`. Creating an item is `{ id, field: "$item", from: null, to: <item> }`; deleting it is the reverse. Replaying the patches in order from an empty subject rebuilds the snapshot exactly.
- An entry created by undo carries `undoes: <v>`.
- An entry whose only operation is `done` marks the end of a round: the user clicked "Done".

## Operations

A request carries a list of operations, applied together or not at all.

| `type`    | Fields                 | Effect                                                                                                                                                                              |
| --------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create`  | `item` (with its `id`) | adds an item                                                                                                                                                                        |
| `delete`  | `id`                   | removes an item; branches pointing to it become empty ports, attached notes and dangers go with it                                                                                  |
| `set`     | `id`, `field`, `value` | changes one field: `text`, `label` (with `branch`), `decidedBy`, `irreversible`, `premortem`, `recommended`, `at`, `size`, `on`, a `framing` field (with `id: "$subject"`), `title` |
| `connect` | `fork`, `branch`, `to` | points a branch at an item, or empties it with `to: null`                                                                                                                           |
| `decide`  | `fork`, `branch`       | sets `chosen`; `branch: null` reopens the fork                                                                                                                                      |
| `undo`    | `v`                    | reverts entry `v` of the same actor (see Undo)                                                                                                                                      |
| `done`    | none                   | marks the end of the user's round                                                                                                                                                   |

Every operation may carry `expect`: a list of `{ id, field, value }` the actor saw when it acted. The server checks each one against the current state; if any differs, the whole request is refused with `conflict`, naming the field, the expected value and the current one. A client sets `expect` from its own latest state, including its own operations not yet acknowledged, so two quick gestures of the same actor never conflict with each other.

The page always sends `expect` for the fields its gesture depended on: `decide` expects the fork's `branches`, so a decision taken on a restructured fork is refused instead of keeping another outcome; `set` expects the field's previous value.

## Idempotency

- A request carries `key`, chosen by the client (a random 128-bit value, hex).
- A key already in the log with the same `hash` returns the stored result (`v` and `patch`) without appending.
- A key already in the log with a different `hash` is refused with `key-reused`.
- A request refused by validation, invariants or `expect` stores nothing, so the same key can be retried after a fix.

## Undo

- `undo` reverts an entry of the same actor, field by field: each `{ field, from, to }` of its patch is set back to `from` only where the field still holds `to`. A field another actor changed since is left as it is and listed in the answer as `kept`.
- If reverting would break an invariant (the branch would point to an item the agent deleted), the undo is refused with `cannot-undo` and the reason; the client then moves to the actor's previous entry, so one stuck entry never blocks the stack.
- The undo stack of an actor is its entries, newest first, skipping entries already undone (pointed to by an `undoes`) and the undo entries themselves. Redo is undo of an undo entry.

## Commit protocol

The owner (the server, or `aplat apply` when no server runs) handles one request at a time:

1. Parse and validate the request; check `key` against the log.
2. Apply the operations to the in-memory subject; check `expect` and the invariants. On failure, answer and store nothing.
3. Append the entry to `<slug>/log.jsonl` and flush it to disk. The entry now counts.
4. Answer the request, then push the entry to every connected page.
5. Write `<slug>/subject.json` to a temporary file and rename it over the old one. This step may lag; it never decides anything.

On start, the owner takes the lock (a lock whose `pid` is dead is taken over), reads `<slug>/subject.json`, then replays every log entry with `v` greater than its `version`. A last line that is not complete JSON is the trace of a crash during step 3: the request was never answered, so the line is dropped. A `<slug>/subject.json` edited by hand is detected because replaying the log up to its `version` does not reproduce it; the owner refuses to start and says so.

## The server

`aplat open <slug>` starts the owner on `127.0.0.1` on a free port and writes `<slug>/server.json`. It accepts a request only if:

- it carries `Authorization: Bearer <token>` (the token is random, created at start, and reaches the page through the URL fragment);
- its `Host` header is `127.0.0.1:<port>` or `localhost:<port>`;
- it has no `Origin` header, or its `Origin` is the server's own;
- its body is `application/json` and at most 1 MB.

Routes: `GET /` the page; `GET /subject` the snapshot and its `version`; `POST /ops` a request; `GET /events?since=<v>` server-sent events, one per committed entry, from `since`; `GET /done?after=<v>` held open until a `done` entry with a greater `v` exists.

## The CLI

| Command                                   | What it does                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| `aplat new <slug> [--title …]`            | creates the folder, an empty snapshot and an empty log                                    |
| `aplat validate <slug>`                   | replays the log, checks the snapshot and the invariants                                   |
| `aplat open <slug>`                       | starts the server, prints the page's URL                                                  |
| `aplat apply <slug> <ops.json> [--key …]` | sends operations as the agent: to the running server, or applied directly behind the lock |
| `aplat wait <slug> [--timeout …]`         | returns when the user clicks "Done"; exit 0, or 124 on timeout                            |
| `aplat report <slug> [--since-done]`      | what the user changed, from the log: decided, edited, added, removed, kept by undo        |

Every command prints JSON on stdout when given `--json`, and that output is a public interface: it changes only with a test that shows the new form.
