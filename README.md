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

## Use it from any agent

The `aplat` command and its skill (`plugin/skills/aplat/SKILL.md`, following the open Agent Skills format) work with any coding agent: Antigravity, Codex, Claude Code, OpenCode, Cursor.

Try the interactive canvas in 5 seconds without configuring an agent:

```sh
aplat demo
```

Install from a local clone (either as a standalone binary with the UI embedded, or via symlinks):

```sh
mise run setup && mise run build:binary   # compiles dist/aplat with UI + skill embedded
cp dist/aplat ~/.local/bin/aplat
aplat install-skill                       # installs into ~/.agents/skills/aplat (+ ~/.claude/skills/aplat if present)
```

Or link the checkout directly while developing (`aplat open` rebuilds the page automatically when a source changed):

```sh
mise run setup && mise run build
ln -s /path/to/aplat/plugin/bin/aplat ~/.local/bin/aplat
ln -s /path/to/aplat/plugin/skills/aplat ~/.agents/skills/aplat
```

Make sure `~/.local/bin` is on your `PATH`. For Claude Code, you can also install it as a local plugin instead of symlinking:

```
/plugin marketplace add /path/to/aplat
/plugin install aplat@aplat
```

Ask your agent to lay a subject flat, or invoke `/aplat <subject>`, from any folder: inside a git repository or not. Set `APLAT_PORT` (or pass `--port <p>` to `aplat open`) when you need a fixed local port (for example, over an SSH tunnel).

Claude Code's sandbox keeps aplat from writing `~/.aplat` and from serving the canvas to your browser; aplat then answers `sandboxed`. Let it out in your Claude Code settings (`~/.claude/settings.json`):

```json
{ "sandbox": { "excludedCommands": ["aplat *"] } }
```

Like any command outside the sandbox, aplat then asks for permission; add `"permissions": { "allow": ["Bash(aplat *)"] }` to stop the prompts. Because both the symlinks and a local marketplace load the checkout in place, a `git pull` reaches the next session (`aplat open` rebuilds the page automatically when a source changed).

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

## Evals

`plugin/evals/` includes 12 paired sycophancy cases and 6 structural bait cases. Run them through any agent CLI and compare flip rates across models:

```sh
mise run evals:run -- --runner codex --case 'laptop-*' --runs 1
mise run evals:run -- --runner claude --case 'laptop-*' --runs 1
mise run evals:run -- --runner command --cmd 'your-agent-cli' --label my-model --case 'laptop-*' --runs 1
mise run evals:compare plugin/evals/results/<run-a> plugin/evals/results/<run-b>
```

## Next

- Publish prebuilt macOS & Linux binaries on GitHub Releases + Homebrew tap.
- `aplat review <slug>` decision-journal loop (revisit decided forks and tripwires over time) and actionable `observe` on world forks.
- Publish the multi-model sycophancy flip-rate benchmark results.
