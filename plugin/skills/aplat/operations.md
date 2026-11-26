# Operations

`aplat apply <slug> - --base <v>` reads a JSON array of operations on stdin and applies all of them or none. They apply in order, so one request can create a box and point a branch at it. `aplat schema` prints the exhaustive JSON Schema.

| `type`    | Fields                 | Effect                                                                                                                                                                                                    |
| --------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create`  | `id`, `item`           | adds a box; a fork is created with `chosen: null`                                                                                                                                                         |
| `set`     | `path`, `value`        | changes one field: `title`, `framing.destination`, `framing.given`, `framing.excluded`, `framing.later`, `<id>.text`, `<id>.irreversible`, `<id>.premortem`, `<id>.recommended`, `<id>.branches.0.label`… |
| `connect` | `fork`, `branch`, `to` | points branch 0 or 1 at a box, or empties it with `to: null`                                                                                                                                              |
| `delete`  | `id`                   | removes a box, with the notes and dangers attached to it                                                                                                                                                  |

Every field of a fork is required: `kind`, `text`, `decidedBy` (`user` or `world`), `irreversible`, `premortem` (text or `null`), `recommended` (0, 1 or `null`; always `null` on a world fork), `chosen` (`null`), `branches` (exactly two `{ label, to }`, `to` an id or `null`). An outcome is `{ kind, text }`; a note or a danger is `{ kind, text, on }`.

The invariants are checked once, after the last operation, so the order of the creates does not matter. A subject laid flat in one request:

```bash
aplat apply filing - --base 1 <<'EOF'
[
  { "type": "set", "path": "framing.destination", "value": "Each file reaches the funder without a manual step" },
  { "type": "set", "path": "framing.given", "value": ["E-signature is in place"] },
  { "type": "set", "path": "framing.excluded", "value": ["Paper filing"] },
  { "type": "set", "path": "framing.later", "value": [{ "text": "Funders without an API", "revisitWhen": "we meet one" }] },
  { "type": "create", "id": "o1", "item": { "kind": "outcome", "text": "Filed through the API" } },
  { "type": "create", "id": "o2", "item": { "kind": "outcome", "text": "Filed by a portal robot" } },
  { "type": "create", "id": "o3", "item": { "kind": "outcome", "text": "The school files by hand" } },
  { "type": "create", "id": "f2", "item": { "kind": "fork", "text": "Does the funder open an API this year?", "decidedBy": "world", "irreversible": false, "premortem": null, "recommended": null, "chosen": null, "branches": [{ "label": "API this year", "to": "o1" }, { "label": "No API", "to": "o2" }] } },
  { "type": "create", "id": "f1", "item": { "kind": "fork", "text": "Who sends the file?", "decidedBy": "user", "irreversible": true, "premortem": "Six months on, incomplete files went out, because nothing checked them first.", "recommended": 0, "chosen": null, "branches": [{ "label": "aplat sends it at the last signature", "to": "f2" }, { "label": "The school sends it", "to": "o3" }] } },
  { "type": "create", "id": "n1", "item": { "kind": "note", "text": "3 schools out of 4 ask for it (survey, May)", "on": "f1" } },
  { "type": "create", "id": "d1", "item": { "kind": "danger", "text": "A filed file cannot be recalled", "on": "f1" } }
]
EOF
```
