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
| `not-on-stack`    | 2    | off the stack            |
| `nothing-to-undo` | 2    | changes nothing          |
| `cannot-undo`     | 2    | breaks an invariant      |
| `not-a-round`     | 2    | no such round            |
| `exists`          | 2    | the subject exists       |
| `locked`          | 2    | another command holds it |
| `edited`          | 2    | edited outside aplat     |
| `io`              | 2    | a write failed           |
| `sandboxed`       | 2    | the sandbox held it      |
| `no-such-subject` | 3    | no such subject          |
| `no-owner`        | 4    | planned                  |
| `timeout`         | 124  | planned                  |

| Command                           | Prints    | Exit            |
| --------------------------------- | --------- | --------------- |
| `aplat new <slug>`                | the slug  | 0, 2            |
| `aplat show <slug>`               | a subject | 0, 2, 3         |
| `aplat validate <slug>`           | a version | 0, 2, 3         |
| `aplat apply <slug> <ops \| ->`   | an entry  | 0, 2, 3         |
| `aplat report <slug> --round <v>` | a report  | 0, 2, 3         |
| `aplat schema`                    | a schema  | 0               |
| `aplat open <slug>`               | a URL     | 0, 2, 3         |
| `aplat wait <slug>`               | a done    | 0, 2, 3, 4, 124 |
| `aplat close <slug>`              | closed    | 0, 2, 3, 4      |
| `aplat demo`                      | a URL     | 0, 2            |
| `aplat install-skill`             | installed | 0               |
| `aplat --version`                 | a version | 0               |

## The server

- Every answer that is not a success is `{ error, detail, hint }`: 401 `forbidden`, 403 `forbidden`, 404 `usage`, 400 `invalid`, 413 `invalid`, 409 for any other refusal, 503 `no-owner` and 500 `internal`.
