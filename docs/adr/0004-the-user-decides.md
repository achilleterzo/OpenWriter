# 0004. The user decides: agent work is reviewable and reversible

Status: Accepted · 2026-12-15 · Postulate

## Context

The assistant and the external agents act on the user's work. They are useful because they act, and risky for the same reason: a wrong edit, a deleted file or an overwritten text can be costly and silent.

## Decision

1. **Agent changes are proposals.** An edit to a document is applied to the editor, marked, undoable and archived as a version; the user accepts or rejects it. The user may turn automatic approval on, per project or in general; it is their choice, never the default.
2. **Nothing is overwritten.** An agent creates new files and fails if the name is taken.
3. **Deleting goes to the trash**, so that it is recoverable, and by default the user is asked first. Exceptions are narrow, named, and recorded as ADRs (see [0006](0006-temporary-files-temp-prefix.md)).
4. **What an agent cannot undo, it does not do alone.** An action that cannot be reversed from inside OpenWriter needs the user's confirmation or a recorded exception.
5. **The agent asks instead of guessing** when a choice matters and is not clear: a few alternatives, not an open question.

## Consequences

The user keeps control and trust at the cost of some friction: dialogs, review marks, a pending change to accept. The friction is reduced by making the safe path cheap (undo, versions, approve-for-me), not by removing the check. A feature that makes agents faster by skipping review needs its own record.

## Where it lives

[The assistant](../guide/assistant.md), `deletePaths` and `confirmInApp` in [main.cjs](../reference/electron/main.cjs.md), the pending-changes extension, the version history.
