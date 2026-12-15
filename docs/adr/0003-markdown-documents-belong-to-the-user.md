# 0003. Markdown is the native format and the documents belong to the user

Status: Accepted · 2026-12-15 · Postulate

## Context

A document editor that rewrites the user's text behind their back, or that stores it in a form only it can read, is not trustworthy. The editor is visual, but the format is Markdown, and the project has gone to lengths to keep what the user wrote exactly as written (extended Markdown, front matter, HTML blocks, the syntax of links and images).

## Decision

1. The native format of a document is Markdown, and the file on disk is the document. Other formats (DOCX, PDF) are imported into Markdown and exported from it.
2. What the user wrote is kept exactly as written: a feature that reads and writes a document must not normalise, reflow or "fix" what it was not asked to change.
3. A document file is written only by the user's own save, or by an explicit user action. An agent never writes a document file behind the editor: its changes reach the open document, marked for review, and nothing reaches the file until the user saves.
4. Metadata about a document (versions, notes, bookmarks, links) is kept beside it, never inside the text, unless the user put it there.

## Consequences

Documents work in any editor and survive the application. Round-trip fidelity of the editor is a requirement, not an extra, and it makes some features harder (anything that would need a richer storage format). New kinds of content must be expressible as Markdown the user could have written.

## Where it lives

[Documents and the editor](../guide/documents-and-editor.md), the Markdown extensions under `src/lib`, [External agents (MCP)](../guide/external-agents.md) ("nothing reaches the file until you save").
