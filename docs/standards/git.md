# Git

Load when: committing, opening a PR, or splitting work into PRs.

- One behaviour change per PR. A refactor goes in its own PR, before the change that needs it. [convention]
- Small PRs: CI warns above 400 changed lines, `bun.lock` aside [guard: scripts/ci/pr-size.ts].
- PR titles follow `type(scope): summary`, with the types `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `ci`, `chore` [guard: scripts/ci/pr-title.ts]. A squash merge makes the title the commit on main; commit subjects on a branch follow the same form. [convention]
- The PR body follows [the template](../../.github/PULL_REQUEST_TEMPLATE.md): Why, What changed, Verification, Agent context. [convention]
- When main breaks, revert first, then fix in a new PR. [convention]
- Merge only with a green `verdict`. GitHub cannot require it on this plan, so review holds the line. [convention]
- The pre-commit hook formats and lints the staged files [guard: .pre-commit-config.yaml].
