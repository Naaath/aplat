# Good

See [the standards](docs/standards.md#rules), `docs/standards.md`, `standards.md` and [the web](https://example.com).

- A rule a tool enforces [guard: scripts/check.ts]
- Templates are not checked: `docs/<page>.md`, `packages/*/src/`, `[guard: <path>]`.
- Anchors are heading ids: [a step](docs/standards.md#the-aplat-command-step-1), [a repeat](docs/standards.md#notes-1), [here](#good).
- Generated files count once ignored by git: `dist/index.html`, and a nested build folder before any build: `docs/built/`.

```sh
cat docs/not-checked-in-code.md
```
