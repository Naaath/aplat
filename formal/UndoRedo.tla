------------------------------ MODULE UndoRedo ------------------------------
(***************************************************************************)
(* Per-actor undo and redo, path by path.                                  *)
(*                                                                         *)
(* Models docs/format.md, "Undo and redo", "The log" (`patch`, `kept`,     *)
(* `undoes`, `redoes`), "Requests and operations" (`set`, `decide`,        *)
(* `undo`, `redo`, `not-on-stack`, the decision-context rule), "Conflicts" *)
(* (the footprint of `undo` and `redo`), and "Invariants" (`premortem`).   *)
(*                                                                         *)
(* The subject is one irreversible fork, f1, with three paths: its         *)
(* premortem (a text), its chosen branch (only the user decides), and its  *)
(* position (a path that never causes a conflict); and an outcome, o4,     *)
(* under f1 through a fork left out, with one path, its text. A change to  *)
(* o4 does not touch f1, and the other way round, but o4 is in f1's        *)
(* decision context. The owner applies one request at a time, so a request *)
(* is one atomic step that appends one entry or, when refused, changes     *)
(* nothing.                                                                *)
(*                                                                         *)
(* Break = "none" is the spec. Every other value is a broken variant that  *)
(* scripts/tla.ts runs to prove each invariant can fail.                   *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Agents,      \* agent sessions, each its own actor ("The log": `actor`)
    MaxEntries,  \* bound on the length of the log
    Break        \* "none", or the name of a broken variant

Breaks == {"none", "no-undo-conflict", "redo-original-patch", "redo-pushes-itself",
           "top-only", "log-refusals", "revert-by-value", "kept-empty",
           "agent-revert-ignores-decided"}
ASSUME Break \in Breaks

Actors == {"user"} \cup Agents

(* Paths ("Paths") and their small value domains. "null" is JSON null. *)
Premortem == "f1.premortem"
Chosen == "f1.chosen"
At == "f1.at"
Outcome4 == "o4.text"
Paths == {Premortem, Chosen, At, Outcome4}
Texts == {"", "a", "b"}
Positions == {"x0", "x1"}
Outcomes == {"t0", "t1"}

(* The item a path belongs to ("Paths"). *)
Item(path) == IF path = Outcome4 THEN "o4" ELSE "f1"

(* Positions are data: they never cause a conflict ("The snapshot"). *)
Meaningful(path) == path # At

VARIABLES
    log,      \* <slug>/log.jsonl: the entries, in order ("The log")
    subject,  \* the subject after the last entry
    stacks    \* each actor's undo and redo stacks, derived from its own entries ("Undo and redo")

vars == <<log, subject, stacks>>

Empty == [p \in Paths |-> CASE p = Premortem -> "" [] p = Chosen -> "null" [] p = At -> "x0" [] p = Outcome4 -> "t0"]

Init ==
    /\ log = <<>>
    /\ subject = Empty
    /\ stacks = [a \in Actors |-> [undo |-> <<>>, redo |-> <<>>]]

-----------------------------------------------------------------------------
(* Helpers *)

Range(s) == {s[i] : i \in DOMAIN s}
Reverse(s) == [i \in 1..Len(s) |-> s[Len(s) - i + 1]]
Remove(s, x) == SelectSeq(s, LAMBDA y : y # x)
PathsOf(patch) == {c.path : c \in Range(patch)}

(* "Invariants", 5, `premortem`: a decided irreversible fork has a non-empty *)
(* premortem. f1 is irreversible.                                           *)
Valid(s) == s[Chosen] # "null" => s[Premortem] # ""

(* The decision-context rule ("Requests and operations"): while f1 is       *)
(* decided, an agent may not change anything in its decision context. Every *)
(* path here is in it: f1's own, and o4's.                                  *)
Allowed(actor, s) == actor = "user" \/ s[Chosen] = "null"

(* An entry. `target` is the `v` of `undoes` or `redoes`, 0 for other kinds. *)
NewEntry(actor, kind, target, patch, kept) ==
    [v |-> Len(log) + 1, actor |-> actor, kind |-> kind, target |-> target,
     patch |-> patch, kept |-> kept]

Apply(s, patch) == [p \in Paths |->
    IF \E i \in DOMAIN patch : patch[i].path = p
    THEN patch[CHOOSE i \in DOMAIN patch : patch[i].path = p /\
                \A j \in DOMAIN patch : patch[j].path = p => j <= i].to
    ELSE s[p]]

(* "Undo and redo": an actor's stacks are derived by replaying its own      *)
(* entries in order. This is one step of that replay, for its next entry e: *)
(* a new entry goes on the undo stack and empties the redo stack; an undo   *)
(* entry takes its target off the undo stack and goes on the redo stack; a  *)
(* redo entry takes its undo entry off the redo stack and puts the original *)
(* entry back on the undo stack. Variant redo-pushes-itself puts the redo   *)
(* entry there instead. The model replays as it appends, so `stacks` always *)
(* equals the replay of the whole log.                                      *)
Derive(st, e) ==
    CASE e.kind = "do" -> [undo |-> Append(st.undo, e.v), redo |-> <<>>]
      [] e.kind = "undo" -> [undo |-> Remove(st.undo, e.target), redo |-> Append(st.redo, e.v)]
      [] e.kind = "redo" ->
           [undo |-> Append(st.undo, IF Break = "redo-pushes-itself" THEN e.v ELSE log[e.target].target),
            redo |-> Remove(st.redo, e.target)]

(* Append entry e: the log, the subject and its actor's stacks move together. *)
Commit(e, s) ==
    /\ log' = Append(log, e)
    /\ subject' = s
    /\ stacks' = [stacks EXCEPT ![e.actor] = Derive(@, e)]

(* The paths an entry of another actor than `actor` wrote after entry w.   *)
OthersWrote(actor, w) ==
    UNION {PathsOf(log[i].patch) : i \in {j \in (w + 1)..Len(log) : log[j].actor # actor}}

(* Revert `changes`, newest change first: each path goes back to `from`     *)
(* only where it still holds `to` and is not in `locked`, the paths another *)
(* actor wrote since, positions included; the others are kept.              *)
Revert(changes, s, locked) ==
    LET cs == Reverse(changes)
        F[i \in 0..Len(cs)] ==
            IF i = 0 THEN [patch |-> <<>>, kept |-> <<>>, s |-> s]
            ELSE LET r == F[i - 1]
                     c == cs[i]
                 IN IF r.s[c.path] = c.to /\ c.path \notin locked
                    THEN [patch |-> Append(r.patch, [path |-> c.path, from |-> c.to, to |-> c.from]),
                          kept |-> r.kept, s |-> [r.s EXCEPT ![c.path] = c.from]]
                    ELSE [patch |-> r.patch, kept |-> Append(r.kept, c.path), s |-> r.s]
    IN F[Len(cs)]

(* Variant redo-original-patch: the redo applies the original entry's patch *)
(* again, where each path still holds its `from`, instead of reverting the  *)
(* undo entry's patch.                                                      *)
Reapply(changes, s, locked) ==
    LET F[i \in 0..Len(changes)] ==
            IF i = 0 THEN [patch |-> <<>>, kept |-> <<>>, s |-> s]
            ELSE LET r == F[i - 1]
                     c == changes[i]
                 IN IF r.s[c.path] = c.from /\ c.path \notin locked
                    THEN [patch |-> Append(r.patch, c), kept |-> r.kept,
                          s |-> [r.s EXCEPT ![c.path] = c.to]]
                    ELSE [patch |-> r.patch, kept |-> Append(r.kept, c.path), s |-> r.s]
    IN F[Len(changes)]

(* "Conflicts": the footprint of an undo or a redo of entry w holds the     *)
(* item of each path of the patch it reverts but a position (the inverse    *)
(* of a `set` depends on its item alone here: f1 has no parent, and o4's    *)
(* fork is left out). It conflicts when an entry after w, by another actor, *)
(* changed an item of its footprint through any path other than a          *)
(* position. Requests carry no `base` here: each actor has seen every entry *)
(* when it sends, so the decision an undo puts back never conflicts.        *)
Footprint(w) == {Item(c.path) : c \in {c \in Range(log[w].patch) : Meaningful(c.path)}}

Conflicts(actor, w) ==
    /\ Break # "no-undo-conflict"
    /\ \E i \in (w + 1)..Len(log) :
        /\ log[i].actor # actor
        /\ \E c \in Range(log[i].patch) : Meaningful(c.path) /\ Item(c.path) \in Footprint(w)

(* What `undo w` or `redo w` would write, before the owner's checks. The   *)
(* paths another actor wrote after w are left alone. Variant               *)
(* revert-by-value reverts them where they hold the entry's `to` again.     *)
Outcome(actor, kind, w) ==
    LET locked == IF Break = "revert-by-value" THEN {} ELSE OthersWrote(actor, w)
    IN IF Break = "redo-original-patch" /\ kind = "redo"
       THEN Reapply(log[log[w].target].patch, subject, locked)
       ELSE Revert(log[w].patch, subject, locked)

(* `nothing-to-undo` or `cannot-undo`: the entry is stuck. *)
Stuck(actor, kind, w) ==
    LET o == Outcome(actor, kind, w) IN o.patch = <<>> \/ ~Valid(o.s)

(* Everything the owner checks except where w sits on the stack. Variant    *)
(* agent-revert-ignores-decided leaves an agent's undo and redo out of the   *)
(* decision-context rule.                                                    *)
WouldLand(actor, kind, w) ==
    /\ ~Stuck(actor, kind, w)
    /\ ~Conflicts(actor, w)
    /\ Allowed(actor, subject) \/ Break = "agent-revert-ignores-decided"

(* `undo v` needs v on the actor's undo stack, `redo v` on its redo stack   *)
(* (`not-on-stack`). Variant top-only accepts only the top of the stack.    *)
OnStack(actor, kind, w) ==
    LET st == IF kind = "undo" THEN stacks[actor].undo ELSE stacks[actor].redo
    IN IF Break = "top-only" THEN st # <<>> /\ st[Len(st)] = w ELSE w \in Range(st)

Accepted(actor, kind, w) == OnStack(actor, kind, w) /\ WouldLand(actor, kind, w)

-----------------------------------------------------------------------------
(* Requests. Each is one step of the owner: steps 1 to 6 of "Commit         *)
(* protocol", with the crash-free log of CommitProtocol.tla.                *)

(* `set` one path, or a premortem and a position in one request (a patch    *)
(* of two paths). Agents set only while f1 is undecided. A request whose    *)
(* result breaks `premortem` is refused with `invalid` and writes nothing.  *)
(* Conflicts of a `set` are left to Conflicts.tla: here it always lands.    *)
SetRequest(actor) ==
    /\ Len(log) < MaxEntries
    /\ Allowed(actor, subject)
    /\ \E patch \in
            {<<[path |-> Premortem, from |-> subject[Premortem], to |-> t]>> : t \in Texts \ {subject[Premortem]}}
            \cup {<<[path |-> At, from |-> subject[At], to |-> x]>> : x \in Positions \ {subject[At]}}
            \cup {<<[path |-> Outcome4, from |-> subject[Outcome4], to |-> t]>> : t \in Outcomes \ {subject[Outcome4]}}
            \cup {<<[path |-> Premortem, from |-> subject[Premortem], to |-> t],
                    [path |-> At, from |-> subject[At], to |-> x]>> :
                  t \in Texts \ {subject[Premortem]}, x \in Positions \ {subject[At]}} :
        /\ Valid(Apply(subject, patch))
        /\ Commit(NewEntry(actor, "do", 0, patch, <<>>), Apply(subject, patch))

(* `decide f1 0`, or `reopen f1`. Only the user decides or reopens.       *)
DecideRequest ==
    /\ Len(log) < MaxEntries
    /\ \E b \in {"0", "null"} \ {subject[Chosen]} :
        LET patch == <<[path |-> Chosen, from |-> subject[Chosen], to |-> b]>> IN
        /\ Valid(Apply(subject, patch))
        /\ Commit(NewEntry("user", "do", 0, patch, <<>>), Apply(subject, patch))

(* `undo v` and `redo v`. Variant log-refusals writes the entry even when   *)
(* the owner should refuse it with `nothing-to-undo` or `cannot-undo`;      *)
(* variant kept-empty writes no `kept`.                                     *)
UndoOrRedo(actor, kind) ==
    /\ Len(log) < MaxEntries
    /\ \E w \in 1..Len(log) :
        /\ OnStack(actor, kind, w)
        /\ \/ WouldLand(actor, kind, w)
           \/ Break = "log-refusals" /\ Stuck(actor, kind, w)
        /\ LET o == Outcome(actor, kind, w)
           IN Commit(NewEntry(actor, kind, w, o.patch, IF Break = "kept-empty" THEN <<>> ELSE o.kept), o.s)

(* The bound is reached: nothing more happens. *)
Done ==
    /\ Len(log) = MaxEntries
    /\ UNCHANGED vars

Undo(actor) == UndoOrRedo(actor, "undo")
Redo(actor) == UndoOrRedo(actor, "redo")

Next ==
    \/ \E a \in Actors : SetRequest(a)
    \/ DecideRequest
    \/ \E a \in Actors : Undo(a)
    \/ \E a \in Actors : Redo(a)
    \/ Done

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Properties *)

(* The actor whose entry last wrote `path` before entry v, or "nobody". *)
LastWriter(path, v) ==
    LET writers == {i \in 1..(v - 1) : path \in PathsOf(log[i].patch)}
    IN IF writers = {} THEN "nobody" ELSE log[CHOOSE i \in writers : \A j \in writers : j <= i].actor

(* An undo or a redo never changes a path whose last write was another      *)
(* actor's: it leaves that path in `kept`.                                  *)
UndoKeepsOthersPaths ==
    \A i \in DOMAIN log :
        log[i].kind \in {"undo", "redo"} =>
            \A path \in PathsOf(log[i].patch) : LastWriter(path, i) = log[i].actor

(* An undo or a redo lands only if no other actor changed an item of the    *)
(* patch it reverts, a moved item aside, through any path but a position,   *)
(* since the entry it reverts.                                              *)
UndoLandsOnlyOnUntouchedItems ==
    \A i \in DOMAIN log :
        log[i].kind \in {"undo", "redo"} =>
            \A j \in (log[i].target + 1)..(i - 1) :
                log[j].actor # log[i].actor =>
                    \A path \in PathsOf(log[j].patch) :
                        ~Meaningful(path) \/ Item(path) \notin Footprint(log[i].target)

(* A redo puts back only what its undo entry reverted, each path to the     *)
(* value the undo took away.                                                *)
RedoReappliesOnlyReverted ==
    \A i \in DOMAIN log :
        log[i].kind = "redo" =>
            \A c \in Range(log[i].patch) :
                \E u \in Range(log[log[i].target].patch) : u.path = c.path /\ u.from = c.to

(* The stacks the rules derive match what each entry's history says: an    *)
(* entry is on the undo stack when its last own undo, if any, was redone;   *)
(* an undo entry is on the redo stack when it is the last word on its       *)
(* target and the actor wrote no new entry since. Each entry is on at most  *)
(* one stack, once.                                                         *)
Chain(actor, w) ==
    {i \in DOMAIN log :
        /\ log[i].actor = actor
        /\ \/ i = w
           \/ log[i].kind = "undo" /\ log[i].target = w
           \/ log[i].kind = "redo" /\ log[log[i].target].target = w}
Latest(set) == CHOOSE i \in set : \A j \in set : j <= i

ExpectedUndo(actor) ==
    {w \in DOMAIN log : log[w].actor = actor /\ log[w].kind = "do" /\
                        log[Latest(Chain(actor, w))].kind # "undo"}
ExpectedRedo(actor) ==
    {u \in DOMAIN log : log[u].actor = actor /\ log[u].kind = "undo" /\
                        Latest(Chain(actor, log[u].target)) = u /\
                        ~\E i \in (u + 1)..Len(log) : log[i].actor = actor /\ log[i].kind = "do"}

StacksFollowTheRules ==
    \A a \in Actors :
        LET st == stacks[a] IN
        /\ Range(st.undo) = ExpectedUndo(a)
        /\ Range(st.redo) = ExpectedRedo(a)
        /\ Len(st.undo) = Cardinality(Range(st.undo))
        /\ Len(st.redo) = Cardinality(Range(st.redo))

(* A stuck entry never blocks the entries below it: whatever sits above,    *)
(* `undo v` of any entry on the stack lands when the owner's checks pass.   *)
StuckNeverBlocks ==
    \A a \in Actors :
        LET st == stacks[a].undo
            stuck == {i \in DOMAIN st : Stuck(a, "undo", st[i])}
        IN \A i \in DOMAIN st :
            (\E j \in stuck : i < j) /\ WouldLand(a, "undo", st[i]) => Accepted(a, "undo", st[i])

(* `nothing-to-undo` and `cannot-undo` write nothing: every undo or redo    *)
(* entry in the log changed something and left the subject valid.           *)
SubjectAfter(i) ==
    LET F[j \in 0..i] == IF j = 0 THEN Empty ELSE Apply(F[j - 1], log[j].patch)
    IN F[i]

RefusalsWriteNothing ==
    \A i \in DOMAIN log :
        log[i].kind \in {"undo", "redo"} =>
            /\ log[i].patch # <<>>
            /\ Valid(SubjectAfter(i))

(* `kept` lists exactly the paths of the reverted patch that the undo or    *)
(* the redo left alone: each path of that patch is either written or kept.  *)
KeptListsWhatWasLeft ==
    \A i \in DOMAIN log :
        log[i].kind \in {"undo", "redo"} =>
            /\ PathsOf(log[i].patch) \cup Range(log[i].kept) = PathsOf(log[log[i].target].patch)
            /\ PathsOf(log[i].patch) \cap Range(log[i].kept) = {}

(* While f1 is decided, no agent entry, an undo or a redo included, changes  *)
(* anything in its decision context. Every path here is in it.              *)
DecidedContextFrozenForAgents ==
    \A i \in DOMAIN log :
        log[i].actor # "user" => SubjectAfter(i - 1)[Chosen] = "null"

=============================================================================
