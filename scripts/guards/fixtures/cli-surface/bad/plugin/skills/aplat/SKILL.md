# aplat

This skill needs aplat 9.0.0 or later: run `aplat --version` first.

1. `aplat new <slug>`, then `aplat show <slug>` on `exists`.
2. Write `<slug>.aplat.json`, as `aplat schema` describes it, then apply it and run `aplat check <slug>`:

```bash
aplat apply <slug> <slug>.aplat.json --since 1
```

3. `aplat open <slug>`, then `aplat wait <slug> --cursor 0` in the background.
4. `aplat report <slug> --round 3`, and `aplat close <slug>` at the end.

| `error`     | What to do          |
| ----------- | ------------------- |
| `no-owner`  | `aplat open <slug>` |
| `not-found` | check the slug      |
