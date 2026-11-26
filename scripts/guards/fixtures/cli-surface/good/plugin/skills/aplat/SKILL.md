# aplat

This skill needs aplat 0.1.0 or later: run `aplat --version` first.

1. `aplat new <slug>`, then `aplat show <slug>` on `exists`.
2. Apply, then `aplat validate <slug>`:

```bash
aplat apply <slug> - --base 1 <<'EOF'
[{ "type": "create", "id": "o1", "item": { "kind": "outcome", "text": "aplat sends it" } }]
EOF
```

3. `aplat open <slug>`, then `aplat wait <slug> --after 0` in the background.
4. `aplat report <slug> --round 3`, and `aplat close <slug>` at the end.
