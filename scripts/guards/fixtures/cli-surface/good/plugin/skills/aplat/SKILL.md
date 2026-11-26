# aplat

This skill needs aplat 0.1.0 or later: run `aplat --version` first.

1. `aplat new <slug> --title "<title>"`, then `aplat show <slug>` on `exists`.
2. Write `<slug>.aplat.json`, as `aplat schema` describes it, then apply it and run `aplat validate <slug>`:

```bash
aplat apply <slug> <slug>.aplat.json --base 1
```

```json
[{ "type": "create", "id": "o1", "item": { "kind": "outcome", "text": "aplat sends it --fast" } }]
```

3. `aplat open <slug>`, then `aplat wait <slug> --after 0` in the background.
4. `aplat report <slug> --round 3 --markdown`, and `aplat close <slug>` at the end.

| `error`    | What to do          |
| ---------- | ------------------- |
| `no-owner` | `aplat open <slug>` |
| `locked`   | run it again        |
