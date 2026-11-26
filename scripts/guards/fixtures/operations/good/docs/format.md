# The subject format

## Requests and operations

| `type`    | Fields                 | Effect                      |
| --------- | ---------------------- | --------------------------- |
| `create`  | `id`, `item`           | adds an item                |
| `delete`  | `id`                   | removes the item            |
| `set`     | `path`, `value`        | changes one field           |
| `connect` | `fork`, `branch`, `to` | points a branch at an item  |
| `decide`  | `fork`, `branch`       | sets `chosen`               |
| `reopen`  | `fork`                 | sets `chosen` back to null  |
| `undo`    | `v`                    | reverts entry `v` (planned) |
| `redo`    | `v`                    | re-applies (planned)        |
| `done`    | none                   | closes the round            |

## Conflicts

| Operation  | Footprint |
| ---------- | --------- |
| `create X` | not read  |
