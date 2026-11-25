# Guards

Load when: adding or changing a lint rule, a guard or a CI gate, or when a review comment repeats.

A rule a tool can check is enforced by the tool, not written down. Reach for, in order: the structure (a package that cannot see the module), a type, a lint rule whose message names the fix, a guard in `scripts/guards/`, a test. Prose comes last, marked `[convention]`.

## Rules

- Every guard is a fitness function: a module in `scripts/guards/` that exports `check(root)` and returns its violations, listed in `scripts/guards/run.ts` and run by `mise run guards` inside `mise run check` [guard: scripts/guards/run.ts].
- Every guard has a fitness test: `scripts/guards/fixtures/<name>/bad` yields the expected violations, `good` yields none. See the bad fixture fail before trusting the guard. [convention]
- Every violation names its fix: what to change, and where. A lint rule's `message` does the same. [convention]
- No warnings: a rule is an error or it is off [guard: mise.toml].
- No suppressions: fix the code, or delete the rule. A suppression needs the owner's sign-off [guard: scripts/guards/suppressions.ts].
- A doc rule that a tool enforces cites it as `[guard: <path>]`; the path must exist [guard: scripts/guards/docs.ts].
- CI has one check to require, `verdict`, which needs every other job and fails unless they all succeeded [guard: scripts/guards/verdict-needs.ts].
- A CI job only calls mise tasks, so CI and a laptop run the same thing. [convention]

## Adding a guard

1. Write `scripts/guards/<name>.ts`, exporting `check(root: string): Violation[]`.
2. Add `fixtures/<name>/bad` and `fixtures/<name>/good`, and `scripts/guards/<name>.test.ts`.
3. Run the test and see it fail on `bad`, then list the guard in `scripts/guards/run.ts`.
4. Cite it next to the rule it enforces, in `AGENTS.md` or a page of `docs/standards/`.
