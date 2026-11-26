# The subject format

## Requests and operations

| `type`    | Fields                 | Effect                     |
| --------- | ---------------------- | -------------------------- |
| `create`  | `item`                 | adds an item               |
| `delete`  | `id`                   | removes the item           |
| `set`     | `path`, `value`        | changes one field          |
| `connect` | `fork`, `branch`, `to` | points a branch at an item |
| `decide`  | `fork`, `branch`       | sets `chosen`              |
| `undo`    | `v`                    | reverts entry `v`          |
| `rename`  | `id`, `text`           | renames an item            |
| `done`    | none                   | closes the round           |
