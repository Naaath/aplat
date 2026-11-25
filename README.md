# Aplat

Lay a subject flat and decide it. Aplat draws a subject as a binary decision graph on a canvas: each fork is a question with two branches, outcomes sit at the end of the paths, notes and dangers sit next to what they annotate. You see everything at once, decide branch by branch, and whatever is rejected greys out.

Private for now.

## Status

The prototype is validated: a Figma-like canvas in three columns. It lives in the obelisk repository at `worktree-prototype-mets-a-plat-compendium:claude/skills/mets-a-plat/prototype-toile.html` (branch:file). It established:

- squares for forks you decide, circles for forks the world decides (Raiffa's decision analysis);
- a graph, not a tree: several branches can lead to one outcome, and a fork whose branches lead to the same place is flagged (Bryant's binary decision diagrams);
- hovering a branch greys out what would fall;
- the suggested order: irreversible first, then what eliminates the most outcomes;
- a brake on irreversible decisions: a pre-mortem is required, then a confirmation;
- text that stays readable when zoomed out;
- the destination anchored on the canvas, and a verdict once everything is decided.

## Stack

- **Engine** (`packages/engine/`, `@aplat/engine`): pure TypeScript. Types, the subject file format, and the computations (what is live, the projection, the ranking, what changes nothing, the verdict).
- **UI** (`packages/ui/`, `@aplat/ui`): React, React Flow (`@xyflow/react`), built by Vite into a static page.
- **CLI** (`packages/cli/`, `@aplat/cli`): `aplat open subject.json`, a small dependency-free server that serves the page, reads and writes the file, and tells the page when the file changes.
- **Toolchain**: Bun workspaces. Bun installs, tests (`bun test`), type-checks (`bun check`) and formats (`bun fmt`). oxlint lints, type-aware. knip finds dead code. Playwright plays the flows with a real mouse. mise is the single entry point.

## Develop

```sh
mise run setup   # once per checkout
mise run dev     # Vite dev server
mise run check   # the CI gates, in parallel
mise run e2e     # Playwright flows
```

`mise tasks` lists everything.

## To decide before coding the engine

- The subject file format, starting from JSON Canvas (Obsidian's open canvas format). It gets attacked by independent reviewers before it is frozen.
- Two writers on one file (the agent and you): a version number, a stale write refused then merged, history kept.
- Who changed what, so the report knows what you touched.
- The engine refuses cycles, forks without two branches, branches pointing to a missing box.
- Placing the agent's new nodes without moving the ones you placed.
- The local server: token, loopback only, DNS-rebinding guard.
- Installing on the VPS, and a "Done" button that replaces "je suis repassé".
