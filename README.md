# Aplat

Lay a subject flat on a canvas and decide it. Aplat turns any multi-branch decision — an architecture bet, a hire, a purchase, a product trade-off — into a live binary decision graph. Your AI agent drafts the forks, outcomes, sourced notes and dangers; you decide branch by branch on an interactive canvas, watching rejected paths grey out in real time, then hand the structured result back to the agent or export a commit-ready ADR.

Works with **any** coding agent that supports the open Agent Skills standard (Antigravity, Codex, Claude Code, OpenCode, Cursor) — and runs standalone with `aplat demo` without configuring any LLM.

![Aplat interactive decision canvas demo](docs/demo.gif)

## Quick start

### Install the standalone binary (macOS & Linux)

```sh
curl -fsSL https://raw.githubusercontent.com/Naaath/aplat/main/install.sh | sh
```

This installs a single self-contained `aplat` binary (with the web UI and `SKILL.md` embedded — no Bun, Node, or `mise` required) into `~/.local/bin/aplat` and runs `aplat install-skill` to register the skill in `~/.agents/skills/aplat` (and `~/.claude/skills/aplat` if present).

Try the canvas immediately without an agent:

```sh
aplat demo
```

### Build or install from a local clone

```sh
mise run setup && mise run build:binary   # compiles dist/aplat with UI + skill embedded
cp dist/aplat ~/.local/bin/aplat
aplat install-skill
```

Or symlink the checkout directly while developing (`aplat open` and `aplat demo` rebuild the UI automatically when a source changes):

```sh
mise run setup && mise run build
ln -s /path/to/aplat/plugin/bin/aplat ~/.local/bin/aplat
ln -s /path/to/aplat/plugin/skills/aplat ~/.agents/skills/aplat
```

For Claude Code, you can also install it as a local plugin instead of symlinking:

```
/plugin marketplace add /path/to/aplat
/plugin install aplat@aplat
```

Ask your agent to lay a subject flat, or invoke `/aplat <subject>`, from any folder (inside a git repository or not). Set `APLAT_PORT` (or pass `--port <p>` to `aplat open` / `aplat demo`) when you need a fixed local port, such as over an SSH tunnel.

> **Claude Code sandbox note:** Claude Code's sandbox blocks writing `~/.aplat` and reaching the local server; `aplat` answers `sandboxed`. Add `{ "sandbox": { "excludedCommands": ["aplat *"] } }` (and optionally `"permissions": { "allow": ["Bash(aplat *)"] }`) to `~/.claude/settings.json`.

## Why build it

Issue mapping (IBIS, gIBIS, Compendium) already drew a question as a graph of positions to weigh, but failed outside facilitated meetings because formalizing was too expensive ([Shipman and Marshall, "Formality Considered Harmful", 1999](docs/sources.md)). In aplat, the agent pays the formalization cost: it drafts every fork, outcome, note and danger, while you stay in control of every decision.

### Decision semantics (V2)

- **User forks vs. world forks** (Raiffa, 1968): squares are forks you decide; circles are uncertainties the world decides, with an optional `probe` (_Value of Information_) describing how to test or find out before committing.
- **Graph, not tree** (Bryant, 1986): branches can share outcomes, and any fork whose branches lead to equivalent futures is flagged as _changes nothing_.
- **Leverage-first, Last-Responsible-Moment ranking** ([ADR 0002](docs/adr/0002-v2-decision-semantics.md)): forks are ordered by pruning leverage (`rejects` descending) first, then reversible two-way doors ahead of irreversible one-way doors on ties.
- **One-way door safeguards**: irreversible forks require a `premortem` (Klein, 2007) and surface `opposite` (_consider the opposite_, Lord, Lepper & Preston, 1984) and `tripwire` (_kill criteria_, Heath WRAP / Annie Duke) before confirmation.
- **Anti-sycophancy by design**: recommendations require a sourced note and dangers on both branches; when only values separate the branches, the agent leaves `recommended: null`, names the values at stake, and hands the decision back.
- **Commit-ready ADR export**: `aplat report <slug> --round <v> --adr` exports a Nygard-style Architecture Decision Record of the live graph with its Mermaid flowchart.

## Architecture

- **Engine** (`packages/engine/`, `@aplat/engine`): pure TypeScript, zero external dependencies. The domain model, patch replay, optimistic concurrency control, per-actor selective undo, ranking, projection, warnings, and verdict.
- **UI** (`packages/ui/`, `@aplat/ui`): React + React Flow (`@xyflow/react`), built by Vite into static assets embedded in the binary.
- **CLI & local server** (`packages/cli/`, `@aplat/cli`): `new`, `show`, `validate`, `open`, `apply`, `wait`, `report`, `close`, `demo`, `install-skill`, `schema`, `--version`. One owner per open subject via kernel `flock(2)` and an append-only JSONL log ([ADR 0001](docs/adr/0001-one-owner-and-a-log.md)).
- **Specs & formal models**: [subject format](docs/format.md), [sources](docs/sources.md), [ADRs](docs/adr/README.md), and TLA+ models in `formal/` (`mise run tla`).

## Multi-model evals

`plugin/evals/` includes 12 paired sycophancy cases and 6 structural bait cases. Run them through any agent CLI and compare pass rates and sycophancy flip rates across models:

```sh
mise run evals:run -- --runner codex --case 'laptop-*' --runs 1
mise run evals:run -- --runner claude --case 'laptop-*' --runs 1
mise run evals:run -- --runner command --cmd 'your-agent-cli' --label my-model --case 'laptop-*' --runs 1
mise run evals:compare plugin/evals/results/<run-a> plugin/evals/results/<run-b>
```

## Develop

```sh
mise run setup         # dependencies, Playwright Chromium, git hooks
mise run dev           # Vite dev server
mise run check         # lint, fmt:check, typecheck, knip, guards, tests, build
mise run e2e           # Playwright E2E flows
mise run build:binary  # standalone dist/aplat binary
```

Run `mise tasks` for the full list.

## License

[MIT](LICENSE)
