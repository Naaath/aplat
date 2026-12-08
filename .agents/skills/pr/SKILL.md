---
name: pr
description: Open or update a pull request in aplat following the repository's CI gates, conventional title format, size check, and PR template. Use whenever committing a branch for review, creating a PR with `gh pr create`, or fixing a failing `ci/pr-title` check.
---

# Pull request workflow for aplat

Follow these steps in order before opening or updating a PR.

## 1. Check scope and diff size

- One behaviour change per PR. A refactor lands in its own PR before the change that needs it ([docs/standards/git.md](../../../docs/standards/git.md)).
- Check diff size against `origin/main` (CI warns above 400 changed lines, `bun.lock` aside):

```sh
mise run pr-size origin/main
```

## 2. Run local gates

```sh
mise run check
```

Run `mise run e2e` as well whenever the change touches `packages/ui/`, `packages/cli/`, or `e2e/`.

## 3. Validate the PR title locally

Every PR is squash-merged, so the PR title becomes the commit subject on `main`. It MUST match `type(scope): summary` (`scripts/ci/pr-title.ts`):

- **Allowed types:** `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `ci`, `chore`
- **Mandatory scope:** lowercase `[a-z0-9-]+` in parentheses (for example `engine`, `ui`, `cli`, `readme`, `e2e`, `ci`, `evals`, `skill`)
- **Summary:** concise English imperative phrase after `: `

Always validate before calling `gh pr create`:

```sh
PR_TITLE='feat(cli): add idle shutdown timeout' mise run pr-title
```

## 4. Write the PR body from the template

Use the four sections of [.github/PULL_REQUEST_TEMPLATE.md](../../../.github/PULL_REQUEST_TEMPLATE.md):

```markdown
## Why

The problem or goal, written for a reader who has not seen the conversation.

## What changed

The behaviour change, then what a reviewer needs to read the diff.

## Verification

Each command run and its result (for example `mise run check`: green).

## Agent context

Model used, what was verified and how, and what was not. Omit if written by a human.
```

## 5. Open or update and confirm CI

```sh
gh pr create --title "type(scope): summary" --body "..."
```

If an existing PR fails `ci/pr-title`, fix the title with `gh pr edit <number> --title "type(scope): summary"` and re-run the failed job (or push a new commit). Merge only when `ci/verdict` is green.
