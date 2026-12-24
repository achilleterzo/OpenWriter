# 0009. Preserve an outside version before replacing a file

Status: Accepted · 2026-12-24 · Builds on [0003](0003-markdown-documents-belong-to-the-user.md) and [0004](0004-the-user-decides.md)

## Context

The document writer used the automatic-version preference to decide whether an outside version should be copied. With automatic versions disabled, saving after a conflict could therefore replace the only copy of the outside text. The same risk existed when Save As selected an existing file, and the text reader had no outside-version check.

## Decision

Before replacing an existing file that differs from the editor's last known text, OpenWriter always stores the outside text in the owning project's history, regardless of the automatic-version preference. Save As over an existing file is treated as an outside version too. The Markdown and text writers use one preservation function before the atomic replacement; an unknown expected text is treated as outside content. If the copy fails, the main process returns an explicit backup-failed result and leaves the original file untouched. The main process stores the exact text it read before it returns a conflict or a changed document for review. The editor can then adopt that text as its comparison base. A read-only tab that follows another window's saves skips this step. Each save entry point handles a failed copy before using the result as a path or marking the tab saved.

Required copies have the same retention priority as manual versions. Marking them automatic could immediately evict the only outside copy when history is full. A missing history owner blocks replacement. The main project owns loose files. A separate backup directory would introduce another store of personal text with its own access and cleanup rules.

## Consequences

Outside text remains recoverable even when ordinary automatic versions are disabled. A failed history write is visible to the user and is safer than completing the save, but it can temporarily prevent saving until the history problem is fixed. Text-reader outside versions are stored as decoded UTF-8 text, while the file being written still keeps its original line-ending and BOM choices.

## Where it lives

`electron/document-save.cjs`, `electron/project-file.cjs`, `electron/document-write.cjs`, `electron/text-file.cjs`, `electron/main.cjs`, `src/App.jsx`, and the document/text writer tests.
