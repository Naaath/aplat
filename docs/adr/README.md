# Architecture decision records

Load when: making a decision that is hard to undo: the architecture, the data model, the subject file format, a public interface.

An ADR records one such decision, so the next reader knows why it holds and what it costs. A reversible choice gets no ADR: make it and move on.

## Format

[Michael Nygard's](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions), one page at most, in `docs/adr/<number>-<title>.md`, numbered in order and never renumbered.

- **Title**: `# 0001. A short noun phrase`.
- **Status**: proposed, accepted, or superseded by another ADR (with its link).
- **Context**: the forces at play, each fact with its source.
- **Decision**: "We will …", in full sentences.
- **Consequences**: what becomes easier and what becomes harder, both.

## Rules

- Before an ADR is accepted, an agent that has not seen the conversation attacks it.
- A superseded ADR stays. Its status names the ADR that replaces it, and the new one links back.

## Index

- [0001. One owner per open subject, and the log is the record](0001-one-owner-and-a-log.md)
- [0002. V2 decision semantics: leverage-first ranking, safeguards, probes and ADR export](0002-v2-decision-semantics.md)
