# Tests

Load when: writing, changing or deleting a test.

## Sizes

- **Small, the engine.** No files, no timers, no network: inputs in, values out. `*.test.ts` next to the code, run by `bun test`. Most tests are small. Engine tests import only `bun:test`, the engine and its declared devDependencies, fast-check for properties [guard: scripts/guards/deps.ts]; no timers or network [convention].
- **Medium, the CLI.** A temporary directory and a server on localhost, both cleaned up by the test. [convention]
- **Large, the flows.** Playwright in `e2e/`, on the built page, with a real mouse. Few: one per user flow. [convention]

## Rules

- No retries [guard: playwright.config.ts]. A flaky test is fixed or deleted the same day. [convention]
- A new test is shown failing before the fix: run it without the fix and paste the failure in the PR's Verification. [convention]
- A test name describes a behaviour: `rejects a fork with one branch`, not `validateFork works`. [convention]
- A test asserts what a user or the agent can observe, so it survives a refactor of the internals. [convention]
- Locally, run the tests of your diff: `mise run test <path>`. CI runs them all. [convention]
