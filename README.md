# Aplat

Lay a subject flat and decide it. Aplat draws a subject as a binary decision graph on a canvas: each fork is a question with two branches, outcomes sit at the end of the paths, notes and dangers sit next to what they annotate. A subject is any decision with branches that lead to different places: a purchase, a move, a hire, a product bet. You see everything at once, decide branch by branch, and whatever is rejected greys out.

Private for now.

## Why build it

Issue mapping (IBIS, gIBIS, Compendium) already drew a question as a graph of positions to weigh. Outside facilitated meetings it failed on the cost of formalizing: people found the extra steps heavy, disagreed on what was an issue and what an argument, and kept the structure going only with a trained facilitator ([Shipman and Marshall, "Formality Considered Harmful", 1999](docs/sources.md)). In aplat the agent is that facilitator. It drafts every fork, outcome, note and danger; you decide, annotate and correct, and never type structure. The cost that sank issue mapping is the part the agent now pays.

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
- **CLI** (`packages/cli/`, `@aplat/cli`): `aplat new`, `open`, `apply`, `wait`, `report`. While a subject is open, its server is the only process that writes it; the page and the agent send it operations.
- **Toolchain**: Bun workspaces. Bun installs, tests (`bun test`), type-checks (`bun check`) and formats (`bun fmt`). oxlint lints, type-aware. knip finds dead code. Playwright plays the flows with a real mouse. mise is the single entry point.

## Use it from Claude Code

The aplat skill and the `aplat` command ship as a Claude Code plugin from this repository (`plugin/`). Install it from a local clone: the plugin runs the clone's CLI with Bun, so the clone needs its dependencies and its built page.

```sh
mise run setup && mise run build   # in the clone, once
```

Then, in Claude Code:

```
/plugin marketplace add /path/to/aplat
/plugin install aplat@aplat
```

Ask Claude to lay a subject flat, or type `/aplat:aplat <subject>`, from any folder: inside a git repository or not.

Claude Code's sandbox keeps aplat from writing `~/.aplat` and from serving the canvas to your browser; aplat then answers `sandboxed`. Let it out in your Claude Code settings (`~/.claude/settings.json`):

```json
{ "sandbox": { "excludedCommands": ["aplat *"] } }
```

Like any command outside the sandbox, aplat then asks for permission; add `"permissions": { "allow": ["Bash(aplat *)"] }` to stop the prompts. A local marketplace loads the plugin in place, so a pull in the clone reaches the next session (`aplat open` builds the page again when a source changed), or the current one after `/reload-plugins`.

## Develop

```sh
mise run setup   # once per checkout
mise run dev     # Vite dev server
mise run check   # the CI gates, in parallel
mise run e2e     # Playwright flows
```

`mise tasks` lists everything.

## Decided

- How two actors share a subject, and why: [ADR 0001](docs/adr/0001-one-owner-and-a-log.md). One owner per open subject, the log as the record, conflicts refused instead of overwritten, per-actor undo.
- The files, operations, server and CLI: [the subject format](docs/format.md). Inside a git repository, a subject lives in `aplat/` under the repository's git common directory, shared by every worktree and never committed; outside one, in `~/.aplat/`.
- The sources the design stands on, and what aplat took from each: [sources](docs/sources.md).

## Next

- A thin version end to end: a minimal engine, the CLI and its server, a canvas showing forks and outcomes with a "Done" button, and the skill that drives them. Proven by one real session from `/aplat` to the report.
- Then the full engine and the full canvas from the prototype, access from the VPS, and replacing mets-a-plat in obelisk.
