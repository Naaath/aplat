---
name: subject-protocol
description: Model-check aplat's subject protocol with TLA+ and TLC (formal/, `mise run tla`). Covers the commit protocol and crashes, per-actor undo and redo, and conflict footprints around a decision. Use when a change touches docs/format.md, docs/adr/0001-one-owner-and-a-log.md, or engine or CLI code that writes the log, starts the owner, undoes, redoes, computes footprints or applies the decision-context rule; or when asked whether the protocol keeps its promises.
---

# Subject protocol

Three TLA+ models check, over every order of steps within small bounds, that the protocol in `docs/format.md` keeps its promises. TLC explores every reachable state of each model. A pass covers the model under its bounds, not the engine. The engine implements the conflicts and the decision context, and its tests replay each variant's path of `formal/Conflicts.tla`. The CLI implements the commit protocol and start, and its tests replay each variant of `formal/CommitProtocol.tla` as a crash of the real command (`APLAT_FAILPOINT`), or as requests to the owner for `key-ignores-actor` and `write-after-failed-cut` (`owner.test.ts`) and over HTTP for `close-in-flight` (`server.test.ts`). Undo and redo have no code yet.

## Run

```sh
mise run tla                  # every check: 30 runs, about 75 seconds on 8 cores
mise run tla -- UndoRedo      # only the checks whose module or variant contains a name
```

The task installs its own JDK (mise task tool) and downloads `tla2tools.jar` v1.7.4 into `node_modules/.cache/tla/`, checking its SHA-256. CI does not run it. Each check writes TLC's full output, trace included, to `node_modules/.cache/tla/<module>-<check>.out`.

Every line must say `ok`. The runner, `scripts/tla.ts`, runs two kinds of check per module:

- `spec`: the model as the spec says (`Break = "none"`), with every invariant of its `.cfg`. Every invariant must hold.
- `<variant>`: the model with one rule broken on purpose (a value of the module's `Break` constant). The invariant the variant targets must fail. This proves the invariant can fail at all.

Read every result with the `/statechart` skill. It turns each violation into its shortest path in plain words, and draws the chart of a passing check when the model is small enough. Write its view in the words of `docs/format.md`: label each step with the request or the crash it is, not with the TLA+ action.

## What is verified

### Commit protocol and start, `formal/CommitProtocol.tla`

Models "Commit protocol" (steps 1 to 7, "On start" 1 to 4), "The log", "Idempotency", `POST /close` of "The server" and the lock of ADR 0001. Bounds: two processes that can become the owner, two request keys, two actors (the user and an agent), two crashes, one outside touch of `subject.json` (deleted, broken or hand-edited), one request in flight per owner. 19,533 states.

| Invariant                | What it promises                                                                                    | Harm it prevents                                                    | Variant that breaks it                                                                                                                                                                                          |
| ------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OneOwner`               | At most one process owns the subject.                                                               | Two owners append entries with the same `v`.                        | `pid-lock`: a lock file a taker breaks when the holder looks dead from its PID namespace. `close-in-flight`: a request whose body still arrives when `POST /close` runs commits after the lock is free.         |
| `NoGapNoDuplicate`       | Every complete line of the log is the entry its position numbers; only a torn last line may differ. | A garbled line or a gap makes the log unreplayable.                 | `no-cut-on-start`: start skips step 2. `no-cut-back`: a failed append is not cut back. `write-after-failed-cut`: the owner goes on writing after the cut-back failed. Each glues the next entry to a torn line. |
| `AnsweredEntriesSurvive` | An answered entry stays whole on its line, whatever crashes after.                                  | A client told "done" loses its change at the next crash.            | `swap-5-6`: the owner replaces the subject and answers before it appends.                                                                                                                                       |
| `ServedSubjectIsReplay`  | Between requests, the owner's subject is the replay of the log.                                     | The page shows a subject the log cannot rebuild.                    | `trust-snapshot`: start skips the `edited` check.                                                                                                                                                               |
| `SnapshotNeverAhead`     | `subject.json` never holds a version the log lacks.                                                 | After a crash the snapshot holds a change that was never committed. | `snapshot-first`: step 7 before step 5.                                                                                                                                                                         |
| `KeyCommittedOnce`       | A key is committed at most once.                                                                    | A retry applies a change twice.                                     | `no-key-lookup`: step 2 skipped.                                                                                                                                                                                |
| `AnswersAreOwn`          | An actor is only ever answered its own entry.                                                       | A request under another actor's key gets their entry, unchecked.    | `key-ignores-actor`: step 2 answers the stored entry whoever asks.                                                                                                                                              |

### Undo and redo, `formal/UndoRedo.tla`

Models "Undo and redo", the `patch`, `kept`, `undoes` and `redoes` of "The log", `undo`, `redo` and the decision-context rule of "Requests and operations", the footprint of `undo` and `redo` in "Conflicts", and the `premortem` invariant. The subject is one irreversible fork, f1, with three paths: `f1.premortem` (three values), `f1.chosen` (two), `f1.at` (two). Bounds: the user, `agent:a` and `agent:b`, logs of up to four entries. 72,526 states.

| Invariant                       | What it promises                                                                                                                                  | Harm it prevents                                                   | Variant that breaks it                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `UndoKeepsOthersPaths`          | An undo or a redo never changes a path another actor wrote last.                                                                                  | Undoing your change erases someone else's later edit.              | `revert-by-value`: a path goes back wherever it holds the entry's `to`, even when another actor wrote it since. |
| `UndoLandsOnlyOnUntouchedItems` | An undo or a redo that takes back more than a move lands only if no other actor changed its item, positions aside, since the entry it reverts.    | An undo reverts half of an item someone else reworked since.       | `no-undo-conflict`: undo skips the conflict check.                                                              |
| `RedoReappliesOnlyReverted`     | A redo puts back only what its undo reverted, to the value the undo took away.                                                                    | A redo brings back a value that was replaced since.                | `redo-original-patch`: the redo applies the original entry's patch.                                             |
| `StacksFollowTheRules`          | The stacks derived from an actor's entries match each entry's history: an entry is on at most one stack, and undo, redo, undo of one entry works. | Undo after redo targets the wrong entry or answers `not-on-stack`. | `redo-pushes-itself`: a redo puts itself on the undo stack, not the original entry.                             |
| `StuckNeverBlocks`              | An entry that cannot be undone never stops the undo of the entries below it.                                                                      | One stuck entry freezes the actor's history.                       | `top-only`: undo accepts only the top of the stack.                                                             |
| `RefusalsWriteNothing`          | Every undo or redo entry changed something and left the subject valid.                                                                            | A refused undo takes its entry off the stack for good.             | `log-refusals`: `nothing-to-undo` and `cannot-undo` are logged.                                                 |

### Conflicts around a decision, `formal/Conflicts.tla`

Models "Conflicts" (footprints computed on what the actor saw and now, the check against `base`, own entries exempt, the two checks of an undo or a redo: what it takes back since the reverted entry, and the decision it puts back as a `decide` from its `base`, and "An undo or a redo that puts a decision back therefore never lands on a branch someone re-pointed since") and the operations and decision-context rule of "Requests and operations". The subject: f1 with branches to f2 and o3, f2 with branches to o4 and o5, danger d1 on f1, which the user may move onto o4, danger d2 that an agent may attach to f2. Agents may reword f2 or o4, rename a branch of f2, re-point it, delete o4 or d1, attach d2. The user may decide f1 either way or reopen it, decide f2, rename a branch of f2, reword o4, move d1 onto o4, undo one of its decisions or reopenings, and redo that undo. Each request, an undo or a redo included, picks any `base` from its actor's last one to the current version. Bounds: the user and `agent:a`, logs of up to four entries (a decision, an agent's change, its undo and its redo). 93,366 states.

"What an actor saw" is the subject at the request's `base`, plus that actor's own entries since, which its page applies without waiting, for an undo or a redo as for any request.

The undo's conflict check is modeled twice: `Conflicts` in `formal/UndoRedo.tla`, path by path, and `RevertConflict` in `formal/Conflicts.tla`, around a decision. Change both when the rule changes. `formal/UndoRedo.tla` has one item, f1, and no `base`: each actor has seen every entry when it sends, so there only the first check runs, on f1 unless the reverted patch moved f1 only.

| Invariant                             | What it promises                                                                                                                                                                                                                           | Harm it prevents                                                                     | Variant that breaks it                                                                                                                                                                                                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DecisionsLandOnWhatTheUserSaw`       | A decision, taken with `decide` or put back by an undo or a redo, lands only if the fork, everything reachable from it, and their texts, branches and labels are what the user saw.                                                        | A decision is recorded on a question an agent changed after the user looked.         | `decide-footprint-fork-only`: the decide footprint keeps only the fork. `undo-always-reopens`: every undo is judged as a reopening, so the undo of a reopening puts a decision back unchecked.                                                                                                                          |
| `DecisionsLandOnTheDangersTheUserSaw` | A decision lands only with the notes and dangers the user saw on that context.                                                                                                                                                             | The danger that informed a decision is gone, and the decision lands anyway.          | `footprint-now-only`: the footprint is computed on the current subject only. `footprint-at-base`: it is computed at `base`, without the actor's own entries since, which can attach a danger. `undo-judged-after-entry`: the decision an undo puts back is judged since the reverted entry, not from the undo's `base`. |
| `DecidedContextFrozenForAgents`       | While a fork is decided, no agent entry changes its decision context or a note or a danger already attached to it.                                                                                                                         | An agent restructures what the user decided, or removes the danger that informed it. | `agent-changes-decided`: no `forbidden` rule. `context-stops-one-level`: the rule protects the fork and its direct branches only. `agent-changes-decided-danger`: the rule leaves attached dangers out.                                                                                                                 |
| `OwnEntriesNeverConflict`             | When every entry after an actor's base is its own, none of its requests gets `conflict`.                                                                                                                                                   | The page cannot send gestures one after another.                                     | `own-entries-conflict`: own entries count in the check.                                                                                                                                                                                                                                                                 |
| `EditsKeepTheirQuestion`              | An edit lands only if each fork with a branch to the edited item is as its actor saw it.                                                                                                                                                   | An edit made for one question lands under a changed one.                             | `footprint-without-parents`: footprints drop "every fork with a branch to".                                                                                                                                                                                                                                             |
| `AnnotationsNeverBlockUndo`           | A note or a danger an agent attached to a decided context never makes the user's undo of that decision get `conflict` (#7): never for a decision on an undecided fork, and not from the latest `base` for a decision that changed another. | Ctrl-Z stops for good on a decision, or skips it and reverts something older.        | `undo-footprint-of-entry`: an undo is judged with the footprint of the entry it reverts, not of what it writes.                                                                                                                                                                                                         |

## What the models assume or leave out

- A crash is the owner process dying. The bytes it wrote stay. Step 5 counts as one atomic append and flush, so a power loss adds nothing.
- An agent may set a position, as the "explicit tidy" of "The snapshot". The decision-context rule covers every path of a decided fork, positions included.
- An undo or a redo by an agent is subject to the decision-context rule.
- A `set` to the value a path already holds, a `delete` of a missing item, and a request on a missing item are refused, as the format now says (`unchanged`, `no-such-item`).
- While a fork is decided, an agent may attach a new danger to its decision context but may not delete one already attached. Only the user moves a danger (d1 onto o4); an agent's move of a danger into or out of a decided context is left out.
- Left out: undoing a decision again after its redo (`formal/UndoRedo.tla` has it), a second agent session around a decision (`formal/UndoRedo.tla` has two), `done` and rounds, `key-reused` for the same actor with other operations (keys stand for requests, so there is no `hash`), multi-operation requests (each operation's footprint after the ones before it is tested in the engine: `conflicts.test.ts`, `properties.test.ts`), `create` of a fork, the server's tokens and events, more than one request in flight per owner, the CLI, and refusals in steps 3 and 4 of the commit protocol, which write nothing.

## Coverage record

Sync commit: the last commit that touched `formal/`. The models describe `docs/format.md` and `docs/adr/0001-one-owner-and-a-log.md` at that commit.

| Model                       | Sections of `docs/format.md`                                                                                                                 | Code                                                                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `formal/CommitProtocol.tla` | Commit protocol (steps and "On start"), The log, Idempotency; ADR 0001 Decision                                                              | `packages/cli/src/store.ts`, `flock.ts`; tests `crash.test.ts`, `owner.test.ts`                    |
| `formal/UndoRedo.tla`       | Undo and redo, The log, Requests and operations (`undo`, `redo`, decision context), Conflicts (`undo`, `redo` row), Invariants (`premortem`) | none yet                                                                                           |
| `formal/Conflicts.tla`      | Conflicts, Requests and operations (operations, decision context), Undo and redo (the undo of a decision), The log (`base`, `patch`)         | `packages/engine/src/conflicts.ts`, `evaluate.ts`; tests `conflicts.test.ts`, `properties.test.ts` |

To see whether a change touches verified ground, diff from the sync commit:

```sh
git diff "$(git log -1 --format=%H -- formal/)" -- docs/format.md docs/adr/0001-one-owner-and-a-log.md
```

When code implements one of these sections, add its files to the table. Replay each variant's path against that code as a test, one step per request or crash. If the code does not show the bug the model shows, suspect the model until a test proves otherwise.

## When a check gives an unexpected result

1. Read the trace with `/statechart`. Give it the module and its `.cfg`, with `Break` set to the failing check's value and only that check's invariant. TLC 1.7.4 reads a config only from the spec's folder, so copy both to a scratch folder outside the repository. TLC's raw trace is also in the `.out` file the runner names.
2. Replay each step against `docs/format.md`, and the engine code once it exists.
3. If every step is something the spec allows, the protocol has a bug. Report the path in the spec's words. Do not weaken the invariant or the model to make it pass.
4. If a step does something the spec forbids, or skips a check the spec makes, the model is wrong. Fix the action and keep its citation of the section.
5. If a variant passes, the invariant lost its power to fail. Fix the model or the invariant before you trust any pass.
6. A TLC error (parse error, deadlock, a value compared with a value of another type) is always a modeling error.

## When the protocol changes on purpose

1. Diff the spec from the sync commit and list the changed sections.
2. Find each section's model in the coverage record. Change the actions to say what the new text says, and cite the section in a comment.
3. For a new promise, add an invariant to the module and its `.cfg`. Add a `Break` value that breaks it, in the module's `Breaks` set and in `scripts/tla.ts`.
4. Run `mise run tla` until every line says `ok`.
5. Commit the spec and the models together, so the last commit that touched `formal/` stays the sync commit. Never commit to `formal/` while `docs/format.md` holds a change the models do not describe yet.
