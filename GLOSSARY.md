# Glossary

The words of the domain. Use them in code, UI labels, docs and commits, and avoid the synonyms. Load when: naming a type, a function, a file or a label.

- **subject**: what is laid flat and decided, one question too big to answer at once, stored as one file. Avoid: project, topic, tree.
- **fork**: a question with exactly two branches, decided by the user. Drawn as a square. Avoid: node, decision, question box.
- **world fork**: a fork the world decides, not the user, so both branches stay in play. Drawn as a circle: a chance node in Raiffa's decision analysis. Avoid: chance node, event, uncertainty.
- **branch**: one of a fork's two ways out: a label and the box it leads to, if any yet. Avoid: option, edge, arrow.
- **outcome**: where a path ends. Several branches can lead to one outcome. Drawn as a triangle pointing at the branches that lead to it: a terminal node in decision trees. Avoid: issue, leaf, result.
- **note**: a fact with its source, attached to the box it concerns. Avoid: comment.
- **danger**: a consequence you would not see by reading the question, attached to the box that carries it. Avoid: risk, warning.
- **frame**: a box on the canvas that groups the boxes of one track; moving it moves what it holds. Avoid: group, section.
- **framing**: the subject's terms: its destination, what is already given, what is excluded, what waits. Avoid: scope, context, frame.
- **destination**: what the subject aims at, from its framing. Anchored on the canvas; every path is measured against it. Avoid: goal, objective.
- **decide**: pick one branch of a fork, which rejects the other. A decision can be reopened. Avoid: choose, resolve, settle.
- **live**: reachable from the top through branches still in play: both branches of a world fork or an open fork, the picked branch of a decided fork. Avoid: active, valid, open.
- **rejected**: no longer live. Greyed out on the canvas. A note or a danger falls with the box it is attached to. Avoid: dead, pruned, eliminated.
- **new**: what an agent created or changed since the user's last Done and that still exists; a move alone is not new. Marked "New" on the canvas. Avoid: updated, unread.
- **sheet**: the right column: the fields of what is selected, the subject when nothing is. Avoid: inspector, properties.
- **tool**: what the pointer does on the canvas: select, place a kind of box, link two boxes. Avoid: mode.
- **projection**: what would stop being live if a fork were decided one way: the forks and outcomes that would fall, and the notes and dangers that fall with them. Shown when hovering a branch. Avoid: preview, simulation.
- **ranking**: the suggested order of the open live forks: irreversible first, then the fork that rejects the most outcomes whichever branch is picked. Avoid: priority, sort.
- **changes nothing**: said of a live fork whose two branches lead to the same thing: the same forks and outcomes, with the same dangers on them, given what is already decided. Notes do not count. Flagged, and left out of the ranking. Avoid: useless, redundant.
- **verdict**: the report once every live fork the user decides is decided: what was decided, what the world will decide, the outcomes still possible, the dangers still in play, what waits. In CI, `verdict` is also the job that sums up the others. Avoid: summary, result.
- **operation**: one change to a subject by one actor: add a fork, decide, attach a note. Avoid: action, event, mutation.
- **log**: the subject's operations in order, kept as its history. Avoid: journal, history (for the data).
- **snapshot**: the whole subject at one version, what replaying the log up to that point gives. Avoid: dump, save.
- **actor**: who made an operation, the user or the agent. Avoid: author, writer, source.
