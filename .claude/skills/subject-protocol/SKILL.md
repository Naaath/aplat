---
name: subject-protocol
description: Model-check aplat's subject protocol with TLA+ and TLC (formal/, `mise run tla`). Covers the commit protocol and crashes, per-actor undo and redo, and conflict footprints around a decision. Use when a change touches docs/format.md, docs/adr/0001-one-owner-and-a-log.md, or engine or CLI code that writes the log, starts the owner, undoes, redoes, computes footprints or applies the decision-context rule; or when asked whether the protocol keeps its promises.
---

# Subject protocol

Three TLA+ models check, over every order of steps within small bounds, that the protocol in `docs/format.md` keeps its promises. TLC explores every reachable state of each model. A pass covers the model under its bounds, not the engine: the engine has no code for these sections yet.

## Run

```sh
mise run tla                  # every check: 22 runs, about 35 seconds on 8 cores
mise run tla -- UndoRedo      # only the checks whose module or variant contains a name
```

The task installs its own JDK (mise task tool) and downloads `tla2tools.jar` v1.7.4 into `node_modules/.cache/tla/`, checking its SHA-256. CI does not run it. Each check writes TLC's full output, trace included, to `node_modules/.cache/tla/<module>-<check>.out`.

Every line must say `ok`. The runner, `scripts/tla.ts`, runs three kinds of check per module:

- `spec`: the model as the spec says (`Break = "none"`), with every invariant of its `.cfg` except the findings. Every invariant must hold.
- `finding <invariant>`: an invariant the spec breaks today. It must still fail. When it passes, the spec fixed it: see "When a check gives an unexpected result".
- `<variant>`: the model with one rule broken on purpose (a value of the module's `Break` constant). The invariant the variant targets must fail. This proves the invariant can fail at all.

Read every result with the `/statechart` skill. It turns each violation into its shortest path in plain words, and draws the chart of a passing check when the model is small enough. Write its view in the words of `docs/format.md`: label each step with the request or the crash it is, not with the TLA+ action.

## What is verified

### Commit protocol and start, `formal/CommitProtocol.tla`

Models "Commit protocol" (steps 1 to 7, "On start" 1 to 4), "The log", "Idempotency" and the lock of ADR 0001. Bounds: two processes that can become the owner, two request keys, two crashes, one outside touch of `subject.json` (deleted, broken or hand-edited). 3,630 states.

| Invariant                | What it promises                                                                                    | Harm it prevents                                                    | Variant that breaks it                                                                                                          |
| ------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `OneOwner`               | At most one process owns the subject.                                                               | Two owners append entries with the same `v`.                        | `pid-lock`: a lock file a taker breaks when the holder looks dead from its PID namespace.                                       |
| `NoGapNoDuplicate`       | Every complete line of the log is the entry its position numbers; only a torn last line may differ. | A garbled line or a gap makes the log unreplayable.                 | `no-cut-on-start`: start skips step 2. `no-cut-back`: a failed append is not cut back. Both glue the next entry to a torn line. |
| `AnsweredEntriesSurvive` | An answered entry stays whole on its line, whatever crashes after.                                  | A client told "done" loses its change at the next crash.            | `swap-5-6`: the owner replaces the subject and answers before it appends.                                                       |
| `ServedSubjectIsReplay`  | Between requests, the owner's subject is the replay of the log.                                     | The page shows a subject the log cannot rebuild.                    | `trust-snapshot`: start skips the `edited` check.                                                                               |
| `SnapshotNeverAhead`     | `subject.json` never holds a version the log lacks.                                                 | After a crash the snapshot holds a change that was never committed. | `snapshot-first`: step 7 before step 5.                                                                                         |
| `KeyCommittedOnce`       | A key is committed at most once.                                                                    | A retry applies a change twice.                                     | `no-key-lookup`: step 2 skipped.                                                                                                |

### Undo and redo, `formal/UndoRedo.tla`

Models "Undo and redo", the `patch`, `kept`, `undoes` and `redoes` of "The log", `undo`, `redo` and the decision-context rule of "Requests and operations", the footprint of `undo` and `redo` in "Conflicts", and the `premortem` invariant. The subject is one irreversible fork, f1, with three paths: `f1.premortem` (three values), `f1.chosen` (two), `f1.at` (two). Bounds: the user, `agent:a` and `agent:b`, logs of up to four entries. 72,072 states.

| Invariant                        | What it promises                                                                                                                                  | Harm it prevents                                                   | Variant that breaks it                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `UndoKeepsOthersPaths`           | An undo or a redo never changes a path another actor wrote last.                                                                                  | Undoing your change erases someone else's later edit.              | Finding 1: the spec breaks it.                                                      |
| `UndoKeepsOthersMeaningfulPaths` | The same, for every path but positions.                                                                                                           | The same, on texts and decisions.                                  | `no-undo-conflict`: undo skips the conflict check.                                  |
| `RedoReappliesOnlyReverted`      | A redo puts back only what its undo reverted, to the value the undo took away.                                                                    | A redo brings back a value that was replaced since.                | `redo-original-patch`: the redo applies the original entry's patch.                 |
| `StacksFollowTheRules`           | The stacks derived from an actor's entries match each entry's history: an entry is on at most one stack, and undo, redo, undo of one entry works. | Undo after redo targets the wrong entry or answers `not-on-stack`. | `redo-pushes-itself`: a redo puts itself on the undo stack, not the original entry. |
| `StuckNeverBlocks`               | An entry that cannot be undone never stops the undo of the entries below it.                                                                      | One stuck entry freezes the actor's history.                       | `top-only`: undo accepts only the top of the stack.                                 |
| `RefusalsWriteNothing`           | Every undo or redo entry changed something and left the subject valid.                                                                            | A refused undo takes its entry off the stack for good.             | `log-refusals`: `nothing-to-undo` and `cannot-undo` are logged.                     |

### Conflicts around a decision, `formal/Conflicts.tla`

Models "Conflicts" (footprints, the check against `base`, own entries exempt, and "An undo or a redo of a decision therefore never lands on a branch someone re-pointed since" for the undo) and the operations and decision-context rule of "Requests and operations". The subject: f1 with branches to f2 and o3, f2 with branches to o4 and o5, danger d1 on f1, danger d2 that an agent may attach to f2. Agents may reword f2 or o4, rename a branch of f2, re-point it, delete o4 or d1, attach d2. The user may decide or reopen f1, decide f2, rename a branch of f2, reword o4, and undo one of its decisions. Each request picks any `base` from its actor's last one to the current version. Bounds: the user and `agent:a`, logs of up to four entries (a decision, its reopening, an agent's change, the undo of the reopening). 45,517 states.

"What an actor saw" is the subject at the request's `base`, plus that actor's own entries since, which its page applies without waiting. For an undo, it is the subject after the entry the undo reverts, since "Conflicts" checks an undo from there.

The undo's conflict check is modeled twice: `Conflicts` in `formal/UndoRedo.tla`, path by path, and `UndoDecision` in `formal/Conflicts.tla`, around a decision. Change both when the rule changes.

| Invariant                             | What it promises                                                                                                                                                          | Harm it prevents                                                             | Variant that breaks it                                                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `DecisionsLandOnWhatTheUserSaw`       | A decision, taken with `decide` or put back by an undo, lands only if the fork, everything reachable from it, and their texts, branches and labels are what the user saw. | A decision is recorded on a question an agent changed after the user looked. | `decide-footprint-fork-only`: the decide footprint keeps only the fork.                                                           |
| `DecisionsLandOnTheDangersTheUserSaw` | A decision lands only with the notes and dangers the user saw on that context.                                                                                            | The danger that informed a decision is gone, and the decision lands anyway.  | Finding 2: the spec breaks it.                                                                                                    |
| `DecidedContextFrozenForAgents`       | While a fork is decided, no agent entry changes its decision context.                                                                                                     | An agent restructures what the user decided.                                 | `agent-changes-decided`: no `forbidden` rule. `context-stops-one-level`: the rule protects the fork and its direct branches only. |
| `OwnEntriesNeverConflict`             | When every entry after an actor's base is its own, none of its requests gets `conflict`.                                                                                  | The page cannot send gestures one after another.                             | `own-entries-conflict`: own entries count in the check.                                                                           |
| `EditsKeepTheirQuestion`              | An edit lands only if each fork with a branch to the edited item is as its actor saw it.                                                                                  | An edit made for one question lands under a changed one.                     | `footprint-without-parents`: footprints drop "every fork with a branch to".                                                       |

## Findings in the spec at a67d00e

1. Positions undo by value, with no conflict. `agent:a` moves f1 from x0 to x1 (entry 1) and back to x0 (entry 2). `agent:b` moves f1 to x1 (entry 3). `agent:a` sends `undo 1`: `f1.at` still holds entry 1's `to`, so the owner sets it to x0, and since positions never conflict, nothing refuses it. `agent:b`'s move is lost. Low harm: positions carry no meaning.
2. The `decide` footprint misses a removed danger. `agent:a` deletes d1, the danger on f1, with base 0 (entry 1). The user, who saw d1 at version 0, decides f1 with base 0. The owner computes the footprint on the current subject, where d1 no longer exists, so entry 1 touches nothing in it, and the decision lands.

## What the models assume or leave out

- A crash is the owner process dying. The bytes it wrote stay. Step 5 counts as one atomic append and flush, so a power loss adds nothing.
- Cutting the log back after a failed write never fails itself. The spec does not say what happens if it does.
- A snapshot whose version is past the log's last entry counts as `edited`. The spec does not cover that case.
- An agent may set a position, as the "explicit tidy" of "The snapshot". The decision-context rule covers every path of a decided fork, positions included.
- An undo or a redo by an agent is subject to the decision-context rule.
- A `set` to the value a path already holds, a `delete` of a missing item, and a request on a missing item are refused. The spec does not say.
- Notes and dangers are outside a decision context, as "Requests and operations" words it. The models therefore let an agent delete a danger attached to a decided fork. The spec says only that an agent "can still attach" them.
- Left out: the redo of a decision, a second agent session around a decision (`formal/UndoRedo.tla` has two), `done` and rounds, `key-reused`, multi-operation requests, `create` of a fork, the server, its tokens and events, the CLI, and refusals in steps 3 and 4 of the commit protocol, which write nothing.

## Coverage record

Sync commit: `a67d00e`. The models describe `docs/format.md` and `docs/adr/0001-one-owner-and-a-log.md` at that commit.

| Model                       | Sections of `docs/format.md`                                                                                                                 | Engine files |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `formal/CommitProtocol.tla` | Commit protocol (steps and "On start"), The log, Idempotency; ADR 0001 Decision                                                              | none yet     |
| `formal/UndoRedo.tla`       | Undo and redo, The log, Requests and operations (`undo`, `redo`, decision context), Conflicts (`undo`, `redo` row), Invariants (`premortem`) | none yet     |
| `formal/Conflicts.tla`      | Conflicts, Requests and operations (operations, decision context), Undo and redo (the undo of a decision), The log (`base`, `patch`)         | none yet     |

To see whether a change touches verified ground, diff from the sync commit:

```sh
git diff a67d00e -- docs/format.md docs/adr/0001-one-owner-and-a-log.md
```

When engine code implements one of these sections, add its files to the table. Replay each finding and each variant's path against that code as a test, one step per request or crash. If the code does not show the bug the model shows, suspect the model until a test proves otherwise.

## When a check gives an unexpected result

1. Read the trace with `/statechart`. Give it the module and its `.cfg`, with `Break` set to the failing check's value and only that check's invariant. TLC 1.7.4 reads a config only from the spec's folder, so copy both to a scratch folder outside the repository. TLC's raw trace is also in the `.out` file the runner names.
2. Replay each step against `docs/format.md`, and the engine code once it exists.
3. If every step is something the spec allows, the protocol has a bug. Report the path in the spec's words. Do not weaken the invariant or the model to make it pass.
4. If a step does something the spec forbids, or skips a check the spec makes, the model is wrong. Fix the action and keep its citation of the section.
5. If a variant passes, the invariant lost its power to fail. Fix the model or the invariant before you trust any pass.
6. If a finding passes, the spec fixed it. Confirm in the diff, then remove the invariant from `findings` in `scripts/tla.ts` and from "Findings in the spec" here.
7. A TLC error (parse error, deadlock, a value compared with a value of another type) is always a modeling error.

## When the protocol changes on purpose

1. Diff the spec from the sync commit and list the changed sections.
2. Find each section's model in the coverage record. Change the actions to say what the new text says, and cite the section in a comment.
3. For a new promise, add an invariant to the module and its `.cfg`. Add a `Break` value that breaks it, in the module's `Breaks` set and in `scripts/tla.ts`.
4. Run `mise run tla` until every line says `ok`.
5. Move the sync commit to the new commit only after the models describe the spec at that commit.
