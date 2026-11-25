# Aplat

A canvas to lay a subject flat as a binary decision graph and decide it. What it does and why: [README.md](README.md).

## Map

- `src/engine/`: pure TypeScript, no React, no DOM. The model, the subject file format and every decision computation. Tested with `bun test`, files next to the code as `*.test.ts`.
- `src/ui/`: the React page (React Flow), built by Vite into `dist/`. It renders the engine's state and sends the user's gestures back to it; it holds no decision logic.
- `src/cli/`: the `aplat` command and its local server.
- `e2e/`: Playwright flows against the built page.

## Rules

- Everything in this repository is in English: names, code, comments, docs, commits, PRs.
- Decision logic lives in the engine. If the UI needs a rule (what is live, what falls, what to decide next), the engine exposes it and tests it.
- Validation lives at the boundaries: the subject file read from disk, the HTTP routes of the CLI, user input. Inside, the types are trusted.
- No dependency, option or code path "just in case": add it with its first caller. knip enforces it.
- Tests assert what a user or the agent can observe. Test names describe a behaviour.

## Commands

`mise` is the single entry point; `mise tasks` lists the tasks.

- `mise run setup`: once per checkout (dependencies, test browser, git hooks).
- `mise run dev`: Vite dev server.
- `mise run check`: the CI gates in parallel: `lint` (oxlint, type-aware), `fmt:check` (bun fmt), `typecheck` (bun check), `knip`, `test` (bun test), `build`.
- `mise run test <path>`: tests of a path.
- `mise run e2e [-- <specs>]`: Playwright flows on the built page.
- `mise run fmt`: format the repository.

Before a PR, `mise run check` and `mise run e2e` are green.
