# Aplat

A canvas to lay a subject flat as a binary decision graph and decide it. What it does and why: [README.md](README.md).

## Map

Bun workspaces under `packages/`. A package imports another only by its name (`@aplat/engine`), declared in its `package.json`.

- `packages/engine/` (`@aplat/engine`): pure TypeScript, no React, no DOM, no Bun, no Node. The model, the subject file format and every decision computation. Tests sit next to the code as `*.test.ts`.
- `packages/ui/` (`@aplat/ui`): the React page (React Flow), built by Vite into `packages/ui/dist/`. It renders the engine's state and sends the user's gestures back to it; it holds no decision logic. `sync/` is the only folder that talks to the server, `commands/` holds the user's gestures and what only the mounted canvas can do, `canvas/` draws one file per item kind, `app/` composes them.
- `packages/cli/` (`@aplat/cli`): the `aplat` command and its local server.
- `e2e/`: Playwright flows against the built page.
- `plugin/`: the Claude Code plugin the root `.claude-plugin/marketplace.json` lists: the `aplat` skill, `bin/aplat` (the checkout's CLI, run with Bun) and the skill's eval cases.
- `scripts/guards/`: the repository's own rules, one module each, run by `mise run guards`.
- `scripts/ci/`: helpers CI runs; `scripts/doctor.ts`: what this machine lacks.
- `formal/`: TLA+ models of the subject protocol, checked by `mise run tla` (`scripts/tla.ts`), outside CI.
- `docs/standards/`: pages to load on demand, below. `docs/adr/`: decisions that are hard to undo.

## Commands

`mise` is the single entry point; `mise tasks` lists the tasks.

- `mise run setup`: once per checkout (dependencies, test browser, git hooks).
- `mise run doctor`: what this machine or checkout lacks, with the command that fixes each gap.
- `mise run dev`: Vite dev server.
- `mise run check`: the CI gates in parallel: `lint` (oxlint, type-aware), `fmt:check` (bun fmt), `typecheck` (bun check -b, every project of the `tsconfig.json` solution), `knip`, `guards`, `test` (bun test), `build`.
- `mise run test <path>`: tests of a path.
- `mise run e2e [-- <specs>]`: Playwright flows on the built page.
- `mise run fmt`: format the repository.
- `mise run evals [-- <claude plugin eval options>]`: the skill's eval cases, real model calls; never part of `check`. It ends with a page to ratify, written by `scripts/evals/ratify.ts` into the results folder.

Before a PR, `mise run check` and `mise run e2e` are green.

## Load when

- [GLOSSARY.md](GLOSSARY.md): naming a type, a function, a file or a label.
- [docs/standards/tests.md](docs/standards/tests.md): writing, changing or deleting a test.
- [docs/standards/guards.md](docs/standards/guards.md): adding or changing a lint rule, a guard or a CI gate, or when a review comment repeats.
- [docs/standards/git.md](docs/standards/git.md): committing, opening a PR, or splitting work into PRs.
- [docs/adr/README.md](docs/adr/README.md): making a decision that is hard to undo.
- [docs/sources.md](docs/sources.md): choosing a library or a pattern, or questioning a design choice.
- [.claude/skills/subject-protocol/SKILL.md](.claude/skills/subject-protocol/SKILL.md): changing `docs/format.md` or ADR 0001, or code that writes the log, starts the owner, undoes, redoes, or computes conflicts.
- [.agents/skills/pr/SKILL.md](.agents/skills/pr/SKILL.md): opening or updating a pull request.

## Rules

A rule a tool enforces cites it; `[convention]` marks the rules review holds.

- Executable where deterministic. A rule that can answer true or false lives in code: a type, a test, a guard, a TLA+ model in `formal/`. Markdown carries the intent, the trade-offs and what needs judgment. A Markdown table that restates code is checked against the code by a guard. Once code implements a section of `docs/format.md`, the code and its tests are the source of truth, and the section explains them. [convention]

- Everything in this repository is in English: names, code, comments, docs, commits, PRs. [convention]
- The engine imports nothing outside itself [guard: scripts/guards/deps.ts] and sees no DOM, Bun or Node types [guard: packages/engine/tsconfig.json].
- A package imports another by its name, declared in its `package.json`, never by a path into it [guard: scripts/guards/deps.ts] [guard: .oxlintrc.json].
- Decision logic lives in the engine. If the UI needs a rule (what is live, what falls, what to decide next), the engine exposes it and tests it. [convention]
- The CLI table of `docs/format.md`, the CLI's commands and the commands the aplat skill runs are the same [guard: scripts/guards/cli-surface.ts].
- Validation lives at the boundaries: the subject file read from disk, the HTTP routes of the CLI, user input. Inside, the types are trusted. [convention]
- In the page, `sync/` imports no other folder, `commands/` only `sync/`, and a feature folder only itself and those two; only `app/` composes features [guard: scripts/guards/deps.ts].
- No dependency, export, file or code path "just in case": add it with its first caller [guard: knip.ts].
- No import cycle, and a `switch` on a union covers every member [guard: .oxlintrc.json].
- No suppression comment and no warning: fix the code, or delete the rule [guard: scripts/guards/suppressions.ts] [guard: mise.toml].
- Every path and heading anchor a doc cites exists, and this file stays under 200 lines [guard: scripts/guards/docs.ts].
- PR titles and commit subjects follow `type(scope): summary` with a lowercase scope (`feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `ci`, `chore`); check with `PR_TITLE='...' mise run pr-title` [guard: scripts/ci/pr-title.ts].
- Name things with the words of the glossary. [convention]
