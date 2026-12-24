# 0009. Preserve an outside version before replacing a file

Status: Accepted · 2026-12-24 · Builds on [0003](0003-markdown-documents-belong-to-the-user.md) and [0004](0004-the-user-decides.md)

## Context

The document writer used the automatic-version preference to decide whether an outside version should be copied. With automatic versions disabled, saving after a conflict could therefore replace the only copy of the outside text. The same risk existed when Save As selected an existing file, and the text reader had no outside-version check.

## Decision

Before replacing an existing file that differs from the editor's last known text, OpenWriter always stores the outside text in the owning project's history, regardless of the automatic-version preference. Save As over an existing file is treated as an outside version too. The Markdown and text writers use one preservation function before the atomic replacement; an unknown expected text is treated as outside content. If the copy fails, the main process returns an explicit backup-failed result and leaves the original file untouched. After conflict resolution, the renderer marks the disk version as requiring this mandatory copy on the retry, and all save entry points show the same warning.

## Consequences

Outside text remains recoverable even when ordinary automatic versions are disabled. A failed history write is visible to the user and is safer than completing the save, but it can temporarily prevent saving until the history problem is fixed. Text-reader outside versions are stored as decoded UTF-8 text, while the file being written still keeps its original line-ending and BOM choices.

## Where it lives

`electron/document-write.cjs`, `electron/text-file.cjs`, `electron/main.cjs`, `src/App.jsx`, and the document/text writer tests.
