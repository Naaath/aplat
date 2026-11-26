# The subject format

## The CLI

| Error             | Exit | When                     |
| ----------------- | ---- | ------------------------ |
| `usage`           | 1    | a bad command line       |
| `internal`        | 1    | aplat failed             |
| `conflict`        | 2    | another actor changed it |
| `key-reused`      | 2    | the key is taken         |
| `invalid`         | 2    | the request is wrong     |
| `forbidden`       | 2    | the user's alone         |
| `not-on-stack`    | 2    | planned                  |
| `nothing-to-undo` | 2    | planned                  |
| `cannot-undo`     | 2    | planned                  |
| `not-a-round`     | 2    | no such round            |
| `exists`          | 2    | the subject exists       |
| `locked`          | 2    | another command holds it |
| `edited`          | 2    | edited outside aplat     |
| `io`              | 2    | a write failed           |
| `no-such-subject` | 3    | no such subject          |
| `no-owner`        | 4    | planned                  |
| `timeout`         | 124  | planned                  |
