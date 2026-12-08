# 0002. V2 decision semantics: leverage-first ranking, safeguards, probes and ADR export

Status: accepted

## Context

An audit of `aplat` against its own sources ([docs/sources.md](../sources.md)) and an adversarial design review uncovered three gaps between the engine and established decision science:

1. **Ranking order inverted Real Options.** `ranking()` placed irreversible forks strictly ahead of every reversible fork, attributing the rule to Bezos's 2015 shareholder letter. Bezos argues that one-way doors must be made _slowly and deliberately_, not _first_. Poppendieck's _Last Responsible Moment_ (Real Options) and Howard & Raiffa's _Value of Information_ show that irreversible commitments should be deferred while high-leverage reversible forks prune the graph and experiments resolve uncertainty. Naively sorting all reversible forks ahead of all irreversible forks would invert causal order (ranking a reversible child ahead of its undecided irreversible parent).
2. **Missing safeguards and probes on forks.** `docs/sources.md` cited Lord, Lepper & Preston (1984) (_Consider the opposite_) for irreversible confirmation, yet `Confirm.tsx` only displayed `premortem`. Neither Heath & Heath's _tripwires / kill criteria_ (_Decisive_, WRAP; Annie Duke, _Quit_) nor Howard & Raiffa's _Value of Information_ experiment (`probe` on a world fork) had a home in the data model.
3. **No commit-ready ADR export.** `aplat report --markdown` renders only the delta of one round, omitting decisions from earlier rounds and failing to filter rejected dangers when summarizing the subject as a whole.

## Decision

We will adopt four targeted changes in V2:

1. **Leverage-first, Last-Responsible-Moment ranking.** `ranking()` sorts open live user forks by `rejects` descending first (preserving parent-before-child causal order and Grove's leverage), then `irreversible: false` before `irreversible: true` (deferring one-way doors on equal leverage), then left-to-right on the canvas.
2. **Three optional nullable fields on `Fork` with no new invariants.** Every `Fork` carries `opposite: string | null` (what would make the other branch right), `tripwire: string | null` (condition under which to revisit or abandon), and `probe: string | null` (experiment to resolve a world fork before committing). All three default to `null` at the CLI schema boundary (`packages/cli/src/schema.ts`), are settable via `set`, and follow the `premortem` precedent: no engine invariant restricts them by `decidedBy` or `irreversible`, so toggling `decidedBy` never destroys user text or triggers `cannot-undo`. Visibility is gated in the UI (`Sheet.tsx`, `Confirm.tsx`, `Report.tsx`).
3. **Confirmation and report surfacing.** `Confirm.tsx` renders non-blank `opposite` and `tripwire` alongside `premortem` without blocking confirmation when they are empty. `Report.tsx` displays `tripwire` distinctly from `premortem`.
4. **Whole-subject ADR export (`aplat report <slug> --round <v> --adr`).** Replays `log.slice(0, round)` and renders a Nygard-style ADR from the **live** graph at round `v`: status (`Accepted` when no live user fork remains open, else `Proposed`), framing, all live decided forks across rounds (with `premortem`, `opposite`, `tripwire`), live open world forks (with `probe`), live outcomes and dangers, deferred items, and the Mermaid flowchart. Passing `--markdown` and `--adr` together is a `usage` error.

## Consequences

- High-leverage reversible forks are no longer eclipsed by low-leverage irreversible forks, while parent forks still precede their children.
- Irreversible confirmations surface both the pre-mortem and _consider the opposite_ / _tripwire_ without adding mandatory friction when blank.
- Any decided subject exports directly to `docs/adr/` with zero manual rewriting.
- Existing `ranking` unit tests and E2E specs asserting `irreversible` strictly first must be updated to the new order.
- Existing pre-1.0 v1 subject snapshots on disk lack the three new keys and must be recreated or re-applied (no external users exist yet; `FORMAT_VERSION` stays `1` until public release).
