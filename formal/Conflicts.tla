------------------------------ MODULE Conflicts ------------------------------
(***************************************************************************)
(* Conflict footprints and the decision-context rule, around a decision.   *)
(*                                                                         *)
(* Models docs/format.md, "Conflicts" (footprints, the check against       *)
(* `base`, own entries exempt, the undo and redo of a decision),          *)
(* "Requests and operations" (`base`, the operations, the decision-context *)
(* rule), "Undo and redo" (the user's undo and redo of a decision), "The   *)
(* log" (`base`, `patch`),                                                  *)
(* and docs/adr/0001-one-owner-and-a-log.md, "Decision".                   *)
(*                                                                         *)
(* The subject: fork f1 with branches to fork f2 and outcome o3; f2 with   *)
(* branches to outcomes o4 and o5; danger d1 on f1, which the user may     *)
(* move onto o4; danger d2, which an agent may create on f2. Positions are *)
(* left out: they never conflict.                                          *)
(* A request is one operation with the `base` its actor last saw; the      *)
(* owner applies one request at a time, so a request is one atomic step    *)
(* that appends one entry or, when refused, changes nothing.               *)
(*                                                                         *)
(* Break = "none" is the spec. Every other value is a broken variant that  *)
(* scripts/tla.ts runs to prove each invariant can fail.                   *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Agents,      \* agent sessions, each its own actor ("The log": `actor`)
    MaxEntries,  \* bound on the length of the log
    Break        \* "none", or the name of a broken variant

Breaks == {"none", "decide-footprint-fork-only", "agent-changes-decided",
           "context-stops-one-level", "own-entries-conflict", "footprint-without-parents",
           "footprint-now-only", "agent-changes-decided-danger", "footprint-at-base",
           "undo-footprint-of-entry", "undo-always-reopens", "undo-judged-after-entry"}
ASSUME Break \in Breaks

Actors == {"user"} \cup Agents

Forks == {"f1", "f2"}
Outcomes == {"o3", "o4", "o5"}
Dangers == {"d1", "d2"}
Items == Forks \cup Outcomes \cup Dangers

(* "Paths": one field of one item. `$item` is the whole item: "present" or *)
(* "null". A branch is `bN.label` and `bN.to`.                             *)
ForkFields == {"$item", "text", "b0.label", "b0.to", "b1.label", "b1.to", "chosen"}
Fields(x) == CASE x \in Forks -> ForkFields
               [] x \in Outcomes -> {"$item", "text"}
               [] x \in Dangers -> {"$item", "text", "on"}
Paths == UNION {{<<x, f>> : f \in Fields(x)} : x \in Items}

Initial == [p \in Paths |->
    CASE p = <<"f1", "b0.to">> -> "f2"
      [] p = <<"f1", "b1.to">> -> "o3"
      [] p = <<"f2", "b0.to">> -> "o4"
      [] p = <<"f2", "b1.to">> -> "o5"
      [] p = <<"d1", "on">> -> "f1"
      [] p = <<"d2", "on">> -> "f2"
      [] p = <<"d2", "$item">> -> "null"
      [] p[2] = "$item" -> "present"
      [] p[2] = "b0.label" -> "Yes"
      [] p[2] = "b1.label" -> "No"
      [] p[2] = "chosen" -> "null"
      [] p[2] = "text" -> "t0"]

VARIABLES
    log,      \* <slug>/log.jsonl: entries with their actor, base, operation and patch ("The log")
    history   \* history[k + 1] is the subject after entry k; history[1] is the subject at version 0

vars == <<log, history>>

Subject == history[Len(history)]
At(k) == history[k + 1]

Init ==
    /\ log = <<>>
    /\ history = <<Initial>>

-----------------------------------------------------------------------------
(* The subject's structure *)

Exists(x, s) == s[<<x, "$item">>] = "present"

Targets(x, s) ==
    IF x \in Forks /\ Exists(x, s) THEN {s[<<x, "b0.to">>], s[<<x, "b1.to">>]} \ {"null"} ELSE {}

(* Every item reachable from x through branches. *)
Reach(x, s) ==
    LET R[n \in 0..Cardinality(Items)] ==
        IF n = 0 THEN Targets(x, s) ELSE R[n - 1] \cup UNION {Targets(y, s) : y \in R[n - 1]}
    IN R[Cardinality(Items)]

(* Every fork with a branch to x. *)
Parents(x, s) == {f \in Forks : Exists(f, s) /\ x \in Targets(f, s)}

(* The notes and dangers attached to any of xs. *)
Attached(xs, s) == {d \in Dangers : Exists(d, s) /\ s[<<d, "on">>] \in xs}

(* "Requests and operations": a decision context is the fork, every item    *)
(* reachable from it through branches, and every branch and label on the    *)
(* way. Variant context-stops-one-level protects the fork and the items its *)
(* branches point to, not what lies under them.                             *)
Context(f, s) ==
    IF Break = "context-stops-one-level" THEN {f} \cup Targets(f, s) ELSE {f} \cup Reach(f, s)

ItemsOf(patch) == {c.path[1] : c \in patch}

Apply(s, patch) == [p \in Paths |-> IF \E c \in patch : c.path = p
                                    THEN (CHOOSE c \in patch : c.path = p).to ELSE s[p]]

-----------------------------------------------------------------------------
(* Operations ("Requests and operations"). Each actor has a small menu.     *)

Op(type, x, field, value) == [type |-> type, x |-> x, field |-> field, value |-> value]

AgentOps ==
    { Op("set", "f2", "text", "t1"),         \* rewords the question under f1
      Op("set", "f2", "b0.label", "L1"),     \* renames a branch under f1
      Op("set", "o4", "text", "t1"),         \* rewords an outcome under f2
      Op("connect", "f2", "b0.to", "o5"),    \* re-points a branch under f1
      Op("delete", "o4", "", ""),            \* removes part of the subtree
      Op("delete", "d1", "", ""),            \* removes the danger on f1
      Op("create", "d2", "on", "f2") }       \* attaches a new danger to f2

UserOps ==
    { Op("decide", "f1", "chosen", "0"),
      Op("decide", "f1", "chosen", "1"),     \* changes a decision already taken
      Op("reopen", "f1", "chosen", "null"),
      Op("decide", "f2", "chosen", "0"),
      Op("set", "f2", "b0.label", "L2"),
      Op("set", "o4", "text", "t2"),
      Op("set", "d1", "on", "o4") }          \* moves the danger on f1 under f2

Menu(a) == IF a = "user" THEN UserOps ELSE AgentOps

(* `delete`: the item and every note and danger attached to it. *)
Removed(x, s) == {x} \cup Attached({x}, s)

(* The branches that point to a removed item, which become empty ports. *)
PortsTo(xs, s) == {p \in Forks \X {"b0.to", "b1.to"} : Exists(p[1], s) /\ s[p] \in xs}

(* The patch an operation writes on subject s: every path it changes. *)
Patch(op, s) ==
    CASE op.type \in {"set", "connect", "decide", "reopen"} ->
           {[path |-> <<op.x, op.field>>, from |-> s[<<op.x, op.field>>], to |-> op.value]}
      [] op.type = "create" ->
           {[path |-> <<op.x, "$item">>, from |-> "null", to |-> "present"]}
      [] op.type = "delete" ->
           {[path |-> <<y, "$item">>, from |-> "present", to |-> "null"] : y \in Removed(op.x, s)}
           \cup {[path |-> p, from |-> s[p], to |-> "null"] : p \in PortsTo(Removed(op.x, s), s)}

(* A request that would change nothing, or names an item that does not     *)
(* exist, is refused with `invalid`. No operation in the menus can break    *)
(* one of the five "Invariants" otherwise.                                  *)
Valid(op, s) ==
    /\ IF op.type = "create" THEN ~Exists(op.x, s) /\ Exists(op.value, s) ELSE Exists(op.x, s)
    /\ (op.type = "connect" \/ op.field = "on") => Exists(op.value, s)
    /\ op.type \in {"set", "connect", "decide", "reopen"} => s[<<op.x, op.field>>] # op.value

(* "Conflicts": the footprint of op, computed by the owner on subject s.    *)
(* Variant footprint-without-parents drops "every fork with a branch to";   *)
(* variant decide-footprint-fork-only keeps only the fork for `decide`. A    *)
(* reopening lands no decision, so its footprint is the fork alone.         *)
Up(xs, s) == IF Break = "footprint-without-parents" THEN {} ELSE UNION {Parents(x, s) : x \in xs}

Footprint(op, s) ==
    CASE op.type = "create" -> {op.value}
      [] op.type = "delete" -> Removed(op.x, s) \cup Up(Removed(op.x, s), s)
      [] op.type = "set" ->
           {op.x} \cup (IF op.x \in Dangers THEN {s[<<op.x, "on">>]} ELSE {})
           \cup (IF op.field = "on" THEN {op.value} ELSE {}) \cup Up({op.x}, s)
      [] op.type = "connect" ->
           ({op.x, op.value, s[<<op.x, op.field>>]} \ {"null"}) \cup Up({op.x}, s)
      [] op.type = "reopen" -> {op.x}
      [] op.type = "decide" ->
           IF Break = "decide-footprint-fork-only" THEN {op.x}
           ELSE {op.x} \cup Reach(op.x, s) \cup Attached({op.x} \cup Reach(op.x, s), s)

(* Refused with `conflict`: an entry after `since`, by another actor,       *)
(* changed an item of the footprint. Variant own-entries-conflict counts    *)
(* the actor's own entries too.                                             *)
ConflictSince(a, footprint, since) ==
    \E i \in (since + 1)..Len(log) :
        /\ log[i].actor # a \/ Break = "own-entries-conflict"
        /\ ItemsOf(log[i].patch) \cap footprint # {}

(* What actor a saw when it sent the request of entry i: the subject at     *)
(* version `from`, with its own entries since then, which its page applies  *)
(* without waiting. For a request, `from` is its base; for an undo or a     *)
(* redo, the entry it reverts, since "Conflicts" checks it from there.      *)
SeenFrom(a, from, i) ==
    LET F[k \in from..(i - 1)] ==
            IF k = from THEN At(from)
            ELSE IF log[k].actor = a THEN Apply(F[k - 1], log[k].patch) ELSE F[k - 1]
    IN F[i - 1]

(* The footprint is computed on the subject actor a saw from `from` and on  *)
(* the current subject, and is the union of both, so an item another actor  *)
(* removed since still counts. Variant footprint-now-only computes it on    *)
(* the current subject alone; variant footprint-at-base computes it on the  *)
(* subject at `from`, without the actor's own entries since.                *)
FootprintBetween(a, op, from) ==
    CASE Break = "footprint-now-only" -> Footprint(op, Subject)
      [] Break = "footprint-at-base" -> Footprint(op, At(from)) \cup Footprint(op, Subject)
      [] OTHER -> Footprint(op, SeenFrom(a, from, Len(log) + 1)) \cup Footprint(op, Subject)

Conflict(a, op, base) == ConflictSince(a, FootprintBetween(a, op, base), base)

(* Refused with `forbidden`: while a fork is decided, an agent changes      *)
(* something in its decision context, or a note or a danger already         *)
(* attached to it. Attaching a new one passes: it is not in the subject     *)
(* yet. Variant agent-changes-decided drops the rule; variant               *)
(* agent-changes-decided-danger leaves attached dangers out of it.          *)
Frozen(f, s) ==
    IF Break = "agent-changes-decided-danger" THEN Context(f, s)
    ELSE Context(f, s) \cup Attached(Context(f, s), s)

Forbidden(a, op, s) ==
    /\ a # "user"
    /\ Break # "agent-changes-decided"
    /\ \E f \in Forks :
        /\ Exists(f, s)
        /\ s[<<f, "chosen">>] # "null"
        /\ ItemsOf(Patch(op, s)) \cap Frozen(f, s) # {}

(* An actor's base never goes back: it is at least the base of its last     *)
(* request, and at most the current version ("Requests and operations").    *)
LastBase(a) ==
    LET mine == {i \in DOMAIN log : log[i].actor = a}
    IN IF mine = {} THEN 0 ELSE log[CHOOSE i \in mine : \A j \in mine : j <= i].base

(* One request, steps 1 to 6 of "Commit protocol". *)
Request(a) ==
    /\ Len(log) < MaxEntries
    /\ \E op \in Menu(a), base \in LastBase(a)..Len(log) :
        /\ Valid(op, Subject)
        /\ ~Forbidden(a, op, Subject)
        /\ ~Conflict(a, op, base)
        /\ LET patch == Patch(op, Subject) IN
           /\ log' = Append(log, [actor |-> a, base |-> base, op |-> op, reverts |-> 0, patch |-> patch])
           /\ history' = Append(history, Apply(Subject, patch))

(* The user's entries an undo or a redo may revert ("Undo and redo"): a    *)
(* decide or a reopen nothing reverted yet (on the undo stack), or an undo  *)
(* entry nothing reverted yet, with no new user entry since, an undo or a   *)
(* redo aside (on the redo stack). Undoing an entry again after its redo is *)
(* left to UndoRedo.tla.                                                    *)
Revertible(v) ==
    /\ log[v].actor = "user"
    /\ ~\E u \in DOMAIN log : log[u].reverts = v
    /\ \/ log[v].op.type \in {"decide", "reopen"}
       \/ /\ log[v].op.type = "undo"
          /\ ~\E i \in (v + 1)..Len(log) : log[i].actor = "user" /\ log[i].reverts = 0

(* The one change of entry v: each entry reverted here changes one `chosen`. *)
ChangeOf(v) == CHOOSE c \in log[v].patch : TRUE

(* What an undo or a redo of v writes, as an operation ("Conflicts"): a     *)
(* `decide` where it puts a branch back in `chosen`, a `reopen` where it    *)
(* puts back `null`. Variant undo-always-reopens judges every one as a      *)
(* `reopen`, so the undo of a reopening lands a decision unchecked.         *)
Writes(v) ==
    LET c == ChangeOf(v)
    IN IF c.from = "null" \/ Break = "undo-always-reopens" THEN Op("reopen", c.path[1], "chosen", "null")
       ELSE Op("decide", c.path[1], "chosen", c.from)

(* The operation of the original entry: v itself, or the entry undo v       *)
(* reverted.                                                                *)
Original(v) == IF log[v].op.type = "undo" THEN log[log[v].reverts].op ELSE log[v].op

(* "Conflicts", the two checks of an undo or a redo of v sent from `base`.  *)
(* What it takes back: every item in the patch it reverts, checked since v  *)
(* (here that patch changes only `chosen`, so its inverse adds nothing).    *)
(* The decision it writes: where it puts a branch back in `chosen`, a       *)
(* `decide` in a request from `base`. Variant undo-footprint-of-entry       *)
(* judges the original entry's operation since v, the rule before #7;       *)
(* variant undo-judged-after-entry judges what it writes since v, ignoring  *)
(* what the user saw at `base`.                                             *)
RevertConflict(v, base) ==
    \/ ConflictSince("user", ItemsOf(log[v].patch), v)
    \/ CASE Break = "undo-footprint-of-entry" ->
              ConflictSince("user", FootprintBetween("user", Original(v), v), v)
         [] Break = "undo-judged-after-entry" ->
              ConflictSince("user", FootprintBetween("user", Writes(v), v), v)
         [] OTHER -> Writes(v).type = "decide" /\ Conflict("user", Writes(v), base)

(* `undo v` of one of the user's decisions or reopenings, or `redo v` of    *)
(* its undo, from any `base` the user may send. It puts `chosen` back where *)
(* it still holds the entry's `to`, else it is refused with                 *)
(* `nothing-to-undo`.                                                       *)
RevertDecision ==
    /\ Len(log) < MaxEntries
    /\ \E v \in DOMAIN log, base \in LastBase("user")..Len(log) :
        LET c == ChangeOf(v)
            patch == {[path |-> c.path, from |-> c.to, to |-> c.from]}
            type == IF log[v].op.type = "undo" THEN "redo" ELSE "undo"
        IN /\ Revertible(v)
           /\ Subject[c.path] = c.to
           /\ ~RevertConflict(v, base)
           /\ log' = Append(log, [actor |-> "user", base |-> base,
                                  op |-> Op(type, c.path[1], "chosen", c.from), reverts |-> v, patch |-> patch])
           /\ history' = Append(history, Apply(Subject, patch))

(* The bound is reached: nothing more happens. *)
Done ==
    /\ Len(log) = MaxEntries
    /\ UNCHANGED vars

Next ==
    \/ \E a \in Actors : Request(a)
    \/ RevertDecision
    \/ Done

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Properties *)

Seen(a, i) == SeenFrom(a, log[i].base, i)

Restrict(s, xs) == [p \in {q \in Paths : q[1] \in xs} |-> s[p]]

(* The fork, every item reachable from it, their texts, branches and labels. *)
ContextView(f, s) == Restrict(s, {f} \cup Reach(f, s))

(* The notes and dangers attached to that context. *)
DangerView(f, s) == Restrict(s, Attached({f} \cup Reach(f, s), s))

(* Every entry that leaves a fork decided: a `decide` with a branch, or an  *)
(* undo or a redo that puts a branch back.                                  *)
UserDecisions ==
    {i \in DOMAIN log : log[i].op.type \in {"decide", "undo", "redo"} /\ log[i].op.value # "null"}

SeenByDecision(i) == Seen("user", i)

(* A decision lands only on the context the user saw: no branch, label,     *)
(* text or part of the subtree differs from it, whoever changed it.         *)
DecisionsLandOnWhatTheUserSaw ==
    \A i \in UserDecisions :
        ContextView(log[i].op.x, At(i - 1)) = ContextView(log[i].op.x, SeenByDecision(i))

(* A decision lands only with the dangers the user saw attached to that     *)
(* context: "what the user saw to decide" (the footprint of `decide`).      *)
DecisionsLandOnTheDangersTheUserSaw ==
    \A i \in UserDecisions :
        DangerView(log[i].op.x, At(i - 1)) = DangerView(log[i].op.x, SeenByDecision(i))

(* While a fork is decided, no agent entry changes its decision context or  *)
(* a note or a danger already attached to it.                               *)
DecidedContextFrozenForAgents ==
    \A i \in DOMAIN log :
        log[i].actor # "user" =>
            \A f \in Forks :
                (Exists(f, At(i - 1)) /\ At(i - 1)[<<f, "chosen">>] # "null")
                    => LET context == {f} \cup Reach(f, At(i - 1))
                       IN ItemsOf(log[i].patch) \cap (context \cup Attached(context, At(i - 1))) = {}

(* An actor's own entries never make its request conflict: when every entry *)
(* after its base is its own, no request it could send is refused with      *)
(* `conflict`.                                                               *)
OwnEntriesNeverConflict ==
    \A a \in Actors :
        \A base \in LastBase(a)..Len(log) :
            (\A i \in (base + 1)..Len(log) : log[i].actor = a)
                => \A op \in Menu(a) : Valid(op, Subject) => ~Conflict(a, op, base)

(* An edit lands only under the questions its actor saw: every fork with a  *)
(* branch to the edited item has the text, labels and branches it had then. *)
EditsKeepTheirQuestion ==
    \A i \in DOMAIN log :
        log[i].op.type \in {"set", "connect", "delete"} =>
            \A f \in Parents(log[i].op.x, At(i - 1)) :
                Restrict(At(i - 1), {f}) = Restrict(Seen(log[i].actor, i), {f})

(* #7: a note or a danger an agent attached to a decided context never     *)
(* blocks the user's undo of that decision. When every entry another actor  *)
(* wrote after the user's decision v attaches a new item, the undo of v is  *)
(* not refused with `conflict`.                                             *)
AnnotationsNeverBlockUndo ==
    \A v \in DOMAIN log, base \in LastBase("user")..Len(log) :
        (/\ log[v].op.type = "decide"
         /\ Revertible(v)
         /\ \A i \in (v + 1)..Len(log) : log[i].actor # "user" => log[i].op.type = "create"
         /\ ChangeOf(v).from = "null" \/ base = Len(log))
            => ~RevertConflict(v, base)

=============================================================================
