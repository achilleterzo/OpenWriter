# 0001. Record architecture decisions

Status: Accepted · 2026-12-15

## Context

The project's reasons live in conversations, commit messages and the heads of those who made the choices. The README already says that keeping the reasoning next to the result "can save you from revisiting the same question months later"; the project should do for itself what it recommends to its users. The design notes under [`docs/design`](../design/) cover whole features after the fact; they do not hold the single decisions.

## Decision

Decisions that constrain other work are recorded as ADRs in this folder, in the format described in the [index](README.md). A record is written when the decision is made, not afterwards from memory, and it is short.

An ADR is not needed for a choice that is local to one file and easy to change. It is needed when a choice limits what others may do later: a rule about data, about what an agent may touch, about how two parts talk to each other.

The agent working on the project may propose an ADR; it does not accept one. Acceptance is the project owner's.

## Consequences

A new feature can be checked against the accepted records. A decision that turns out wrong is superseded by a new record, not edited away, so the history of why stays readable. The cost is a few minutes of writing per decision.
