# The subject format

## The CLI

| Command                 | Prints          | Exit |
| ----------------------- | --------------- | ---- |
| `aplat new <slug>`      | `{ version }`   | 0, 2 |
| `aplat show <slug>`     | the subject     | 0, 3 |
| `aplat validate <slug>` | `{ version }`   | 0, 3 |
| `aplat open <slug>`     | `{ url }`       | 0, 3 |
| `aplat apply <slug> -`  | the entry       | 0, 2 |
| `aplat wait <slug>`     | `{ done }`      | 0, 4 |
| `aplat report <slug>`   | the report      | 0, 2 |
| `aplat stale <slug>`    | `{ stale }`     | 0    |
| `aplat demo`            | `{ url }`       | 0, 2 |
| `aplat install-skill`   | `{ installed }` | 0    |
| `aplat schema`          | the schema      | 0    |
| `aplat --version`       | `{ version }`   | 0    |
