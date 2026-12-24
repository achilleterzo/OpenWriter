# 0006. Temporary files of the assistant are marked `temp~`

Status: Accepted · 2026-12-15 · Exception to [0004](0004-the-user-decides.md), point 3

## Context

The assistant sometimes creates files only for its own work: a test export, a working draft. Asking the user to confirm the deletion of a file the user never asked for is noise, and a reason to leave clutter in the project.

## Decision

1. A file whose name starts with `temp~` (for example `temp~draft.md`) is a temporary file of the assistant. `delete_file` removes it without asking the user.
2. The deletion goes to the trash, so it stays recoverable.
3. The exception is narrow: **files only** (a folder, even one called `temp~…`, always asks), and a `temp~` document that has a converted original (DOCX/PDF) asks like any other.
4. The assistant must use the prefix only for scratch files of its own, never for anything the user should keep, and must not delete a file it did not mark this way without asking.

## Consequences

Scratch work is cleaned up without friction and the rule is checkable from the name alone. A user's file that happens to start with `temp~` can be trashed without a question, though recoverably; the prefix is unusual enough that we accept it. The external MCP server has no deletion tool, so the rule applies to the built-in assistant only.

## Where it lives

[temp-files.cjs](../reference/electron/temp-files.cjs.md), `tools:delete-path` in [main.cjs](../reference/electron/main.cjs.md), the tool descriptions in [aiTools.js](../reference/src/lib/aiTools.js.md).
