--------------------------- MODULE CommitProtocol ---------------------------
(***************************************************************************)
(* The owner of one subject, its files, and its crashes.                   *)
(*                                                                         *)
(* Models docs/format.md, "Commit protocol" (steps 1 to 7 and "On start"   *)
(* steps 1 to 4), "The log", "Idempotency", and                            *)
(* docs/adr/0001-one-owner-and-a-log.md, "Decision". The subject itself    *)
(* is reduced to the keys of the requests applied, in order: replaying the *)
(* log must give it back exactly.                                          *)
(*                                                                         *)
(* Break = "none" is the spec. Every other value is a broken variant that  *)
(* scripts/tla.ts runs to prove each invariant can fail.                   *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Procs,       \* processes that can become the owner: `aplat open` or `aplat apply`
    Keys,        \* idempotency keys of the requests clients send ("Idempotency")
    MaxCrashes,  \* bound on crashes over a whole behavior
    Break        \* "none", or the name of a broken variant

Breaks == {"none", "swap-5-6", "no-cut-on-start", "no-cut-back",
           "snapshot-first", "trust-snapshot", "pid-lock", "no-key-lookup"}
ASSUME Break \in Breaks

VARIABLES
    log,       \* <slug>/log.jsonl, one element per line ("The log")
    snap,      \* <slug>/subject.json ("The snapshot"): missing, not JSON, or a version and a subject
    lock,      \* the process holding flock(2) on <slug>/lock, or "nobody" ("On start", step 1)
    pc,        \* where each process is in "On start" or "Commit protocol"
    mem,       \* each owner's subject in memory: the keys applied, in order
    pending,   \* each owner's entry between step 4 and step 6, or "none"
    answered,  \* history: every entry an owner answered (step 6, or a replay in step 2)
    outside,   \* history: whether someone already damaged or edited subject.json
    crashes    \* number of crashes so far

vars == <<log, snap, lock, pc, mem, pending, answered, outside, crashes>>

(* A line of log.jsonl. A torn line is the start of a write cut short: it   *)
(* has no newline. A garbled line ends with a newline but is not JSON: it  *)
(* is what a write appended after a torn line leaves.                       *)
Entry(v, k) == [kind |-> "entry", v |-> v, key |-> k]
Torn == [kind |-> "torn"]
Garbled == [kind |-> "garbled"]

(* Appending a line after a torn line glues the two into one garbled line. *)
AppendLine(l, line) ==
    IF l # <<>> /\ l[Len(l)].kind = "torn"
    THEN SubSeq(l, 1, Len(l) - 1) \o <<Garbled>>
    ELSE Append(l, line)

Entries(l) == SelectSeq(l, LAMBDA line : line.kind = "entry")

(* Replaying the log from the empty subject ("The snapshot", first bullet). *)
Replay(l) == [i \in 1..Len(Entries(l)) |-> Entries(l)[i].key]

Range(s) == {s[i] : i \in DOMAIN s}

(* subject.json: missing, not valid JSON, or the subject after `version`. *)
Missing == [file |-> "missing", version |-> 0, subject |-> <<>>]
NotJson == [file |-> "not json", version |-> 0, subject |-> <<>>]
Json(v, s) == [file |-> "json", version |-> v, subject |-> s]

(* The edit someone made to subject.json outside aplat. *)
EditMark == "edited outside aplat"

Init ==
    /\ log = <<>>
    /\ snap = Missing
    /\ lock = "nobody"
    /\ pc = [p \in Procs |-> "down"]
    /\ mem = [p \in Procs |-> <<>>]
    /\ pending = [p \in Procs |-> "none"]
    /\ answered = {}
    /\ outside = FALSE
    /\ crashes = 0

-----------------------------------------------------------------------------
(* On start *)

(* "On start", step 1: flock(LOCK_EX | LOCK_NB). The kernel gives it to one *)
(* process; a taker that finds it held answers `locked` and changes        *)
(* nothing. Variant pid-lock: the earlier design's lock file, which a      *)
(* taker breaks when the holder looks dead from its PID namespace.         *)
TakeLock(p) ==
    /\ pc[p] = "down"
    /\ \/ lock = "nobody"
       \/ Break = "pid-lock" /\ lock # p
    /\ lock' = p
    /\ pc' = [pc EXCEPT ![p] = "cut"]
    /\ UNCHANGED <<log, snap, mem, pending, answered, outside, crashes>>

(* "On start", step 2: cut log.jsonl after its last newline. *)
CutAfterLastNewline(p) ==
    /\ pc[p] = "cut"
    /\ log' = IF Break # "no-cut-on-start" /\ log # <<>> /\ log[Len(log)].kind = "torn"
              THEN SubSeq(log, 1, Len(log) - 1)
              ELSE log
    /\ pc' = [pc EXCEPT ![p] = "load"]
    /\ UNCHANGED <<snap, lock, mem, pending, answered, outside, crashes>>

(* "On start", steps 3 and 4: read subject.json, rebuild it from the log if *)
(* it is missing or not JSON, refuse `edited` if replaying the log up to    *)
(* its version gives something else, then replay the entries after it.     *)
(* Both steps only read, so they are one step here.                        *)
(* Step 3: a snapshot whose version is past the log's last entry counts   *)
(* as edited.                                                              *)
SnapshotIsEdited(l) ==
    /\ snap.file = "json"
    /\ \/ snap.version > Len(Replay(l))
       \/ snap.subject # SubSeq(Replay(l), 1, snap.version)

Load(p) ==
    /\ pc[p] = "load"
    /\ IF SnapshotIsEdited(log) /\ Break # "trust-snapshot"
       THEN \* refuses to start with `edited`: the process exits and the kernel frees the lock
            /\ pc' = [pc EXCEPT ![p] = "down"]
            /\ lock' = IF lock = p THEN "nobody" ELSE lock
            /\ UNCHANGED mem
       ELSE /\ mem' = [mem EXCEPT ![p] =
                IF snap.file # "json" THEN Replay(log)
                ELSE snap.subject \o SubSeq(Replay(log), snap.version + 1, Len(Replay(log)))]
            /\ pc' = [pc EXCEPT ![p] = "idle"]
            /\ UNCHANGED lock
    /\ UNCHANGED <<log, snap, pending, answered, outside, crashes>>

-----------------------------------------------------------------------------
(* Commit protocol: the owner handles one request at a time. *)

(* Steps 1 to 4 only read and compute in memory, so they are one step.      *)
(* Step 2: a key already in the log answers the stored entry, marked        *)
(* replayed, without appending ("Idempotency"). Steps 3 and 4 refuse        *)
(* requests without writing anything; a refusal is a step that changes     *)
(* nothing, so it is left out. Clients may send or resend any key at any   *)
(* time: a retry after a lost answer is the same request.                  *)
Receive(p, k) ==
    /\ pc[p] = "idle"
    /\ IF k \in Range(mem[p]) /\ Break # "no-key-lookup"
       THEN /\ answered' = answered \cup
                    {Entry(CHOOSE i \in DOMAIN mem[p] : mem[p][i] = k, k)}
            /\ UNCHANGED <<pc, pending>>
       ELSE /\ pending' = [pending EXCEPT ![p] = [v |-> Len(mem[p]) + 1, key |-> k, len |-> Len(log)]]
            /\ pc' = [pc EXCEPT ![p] = CASE Break = "swap-5-6" -> "replace"
                                         [] Break = "snapshot-first" -> "early-snapshot"
                                         [] OTHER -> "append"]
            /\ UNCHANGED answered
    /\ UNCHANGED <<log, snap, lock, mem, outside, crashes>>

(* Step 5: append the entry to log.jsonl and flush it. One atomic step: the *)
(* line is on disk, whole, when the step ends.                              *)
AppendAndFlush(p) ==
    /\ pc[p] = "append"
    /\ log' = AppendLine(log, Entry(pending[p].v, pending[p].key))
    /\ pc' = [pc EXCEPT ![p] = IF Break = "swap-5-6" THEN "snapshot" ELSE "replace"]
    /\ UNCHANGED <<snap, lock, mem, pending, answered, outside, crashes>>

(* Step 5 fails: the write stopped partway, or wrote the whole line and the *)
(* flush failed. The owner still has to cut the file back.                  *)
AppendFails(p) ==
    /\ pc[p] = "append"
    /\ log' \in {log, AppendLine(log, Torn),
                 AppendLine(log, Entry(pending[p].v, pending[p].key))}
    /\ pc' = [pc EXCEPT ![p] = "cut-back"]
    /\ UNCHANGED <<snap, lock, mem, pending, answered, outside, crashes>>

(* Step 5, failure branch: cut the file back to its length before the       *)
(* write, discard the copy, answer `io`. Variant no-cut-back skips the cut. *)
CutBack(p) ==
    /\ pc[p] = "cut-back"
    /\ log' = IF Break = "no-cut-back" THEN log ELSE SubSeq(log, 1, pending[p].len)
    /\ pending' = [pending EXCEPT ![p] = "none"]
    /\ pc' = [pc EXCEPT ![p] = "idle"]
    /\ UNCHANGED <<snap, lock, mem, answered, outside, crashes>>

(* Step 6: replace the subject with the copy and answer. *)
ReplaceAndAnswer(p) ==
    /\ pc[p] = "replace"
    /\ mem' = [mem EXCEPT ![p] = Append(@, pending[p].key)]
    /\ answered' = answered \cup {Entry(pending[p].v, pending[p].key)}
    /\ pc' = [pc EXCEPT ![p] = CASE Break = "swap-5-6" -> "append"
                                 [] Break = "snapshot-first" -> "idle"
                                 [] OTHER -> "snapshot"]
    /\ pending' = IF Break = "swap-5-6" THEN pending ELSE [pending EXCEPT ![p] = "none"]
    /\ UNCHANGED <<log, snap, lock, outside, crashes>>

(* Step 7: write subject.json to a temporary file, flush it, rename it over *)
(* the old one. The rename is atomic, so the step is too.                   *)
WriteSnapshot(p) ==
    /\ pc[p] = "snapshot"
    /\ snap' = Json(Len(mem[p]), mem[p])
    /\ pc' = [pc EXCEPT ![p] = "idle"]
    /\ pending' = [pending EXCEPT ![p] = "none"]
    /\ UNCHANGED <<log, lock, mem, answered, outside, crashes>>

(* Step 7 "may lag": the owner goes on without writing the snapshot now. *)
SnapshotLags(p) ==
    /\ pc[p] = "snapshot"
    /\ pc' = [pc EXCEPT ![p] = "idle"]
    /\ pending' = [pending EXCEPT ![p] = "none"]
    /\ UNCHANGED <<log, snap, lock, mem, answered, outside, crashes>>

(* Variant snapshot-first: the earlier design, the state file written       *)
(* before the log (ADR 0001, "Context", failure 1).                         *)
EarlySnapshot(p) ==
    /\ pc[p] = "early-snapshot"
    /\ snap' = Json(pending[p].v, Append(mem[p], pending[p].key))
    /\ pc' = [pc EXCEPT ![p] = "append"]
    /\ UNCHANGED <<log, lock, mem, pending, answered, outside, crashes>>

(* `POST /close`: the owner writes the snapshot and exits; the kernel frees *)
(* the lock ("The server").                                                 *)
Close(p) ==
    /\ pc[p] = "idle"
    /\ snap' = Json(Len(mem[p]), mem[p])
    /\ pc' = [pc EXCEPT ![p] = "down"]
    /\ lock' = IF lock = p THEN "nobody" ELSE lock
    /\ mem' = [mem EXCEPT ![p] = <<>>]
    /\ UNCHANGED <<log, pending, answered, outside, crashes>>

-----------------------------------------------------------------------------
(* Crashes and the outside world *)

(* The process dies between any two steps. The kernel frees flock(2)        *)
(* however the process ends ("On start", step 1); the pid-lock variant's    *)
(* lock file stays behind.                                                  *)
Die(p) ==
    /\ pc' = [pc EXCEPT ![p] = "down"]
    /\ lock' = IF lock = p /\ Break # "pid-lock" THEN "nobody" ELSE lock
    /\ mem' = [mem EXCEPT ![p] = <<>>]
    /\ pending' = [pending EXCEPT ![p] = "none"]
    /\ crashes' = crashes + 1

Crash(p) ==
    /\ pc[p] # "down"
    /\ crashes < MaxCrashes
    /\ Die(p)
    /\ UNCHANGED <<log, snap, answered, outside>>

(* The process dies in the middle of step 5: part of the line is on disk. *)
CrashMidAppend(p) ==
    /\ pc[p] = "append"
    /\ crashes < MaxCrashes
    /\ log' = AppendLine(log, Torn)
    /\ Die(p)
    /\ UNCHANGED <<snap, answered, outside>>

(* Someone deletes subject.json, breaks its JSON, or edits it by hand.      *)
(* "On start", step 3 must rebuild the first two and refuse the third.     *)
TouchSnapshot ==
    /\ ~outside
    /\ snap' \in {Missing, NotJson} \cup
                 (IF snap.file # "json" THEN {} ELSE {[snap EXCEPT !.subject = Append(@, EditMark)]})
    /\ outside' = TRUE
    /\ UNCHANGED <<log, lock, pc, mem, pending, answered, crashes>>

Next ==
    \/ \E p \in Procs :
        \/ TakeLock(p)
        \/ CutAfterLastNewline(p)
        \/ Load(p)
        \/ \E k \in Keys : Receive(p, k)
        \/ AppendAndFlush(p)
        \/ AppendFails(p)
        \/ CutBack(p)
        \/ ReplaceAndAnswer(p)
        \/ WriteSnapshot(p)
        \/ SnapshotLags(p)
        \/ EarlySnapshot(p)
        \/ Close(p)
        \/ Crash(p)
        \/ CrashMidAppend(p)
    \/ TouchSnapshot

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Properties *)

(* At most one process owns the subject (ADR 0001, "Decision"). *)
OneOwner == Cardinality({p \in Procs : pc[p] # "down"}) <= 1

(* "The log": `v` counts entries from 1, without gaps. Every complete line  *)
(* is the entry its position numbers; only a torn last line may differ,     *)
(* and the next start cuts it.                                              *)
NoGapNoDuplicate ==
    \A i \in 1..Len(log) :
        \/ log[i].kind = "entry" /\ log[i].v = i
        \/ log[i].kind = "torn" /\ i = Len(log)

(* An entry the owner answered is on its line of the log, whole, whatever  *)
(* crashed since (step 5 before step 6).                                    *)
AnsweredEntriesSurvive ==
    \A e \in answered : e.v <= Len(log) /\ log[e.v] = e

(* Between two requests, the owner's subject is the replay of the log       *)
(* (ADR 0001: "a crash at any point leaves a state that replays to the     *)
(* same result"). Whatever subject.json holds, it never decides.           *)
ServedSubjectIsReplay ==
    \A p \in Procs : pc[p] = "idle" => mem[p] = Replay(log)

(* subject.json never holds a version the log does not (step 7 after 5). *)
SnapshotNeverAhead ==
    snap.file = "json" => snap.version <= Len(Replay(log))

(* A key is committed at most once: a retry returns the stored entry. *)
KeyCommittedOnce ==
    \A i, j \in DOMAIN Entries(log) :
        Entries(log)[i].key = Entries(log)[j].key => i = j

=============================================================================
