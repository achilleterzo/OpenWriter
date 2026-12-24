# 0002. Local first: the user's data is plain files on their computer

Status: Accepted · 2026-12-15 · Postulate

## Context

OpenWriter is "a local-first, document-driven workspace for AI-assisted creation". The work of the user (sources, drafts, decisions) must outlive the application, the provider and the model: the README promises that the work can be picked up "in another session, with another model, or in any editor that reads Markdown".

## Decision

1. Everything the user produces is kept as ordinary files in a folder of theirs, readable without OpenWriter.
2. What the application needs for itself (settings, history, notes, memory, conversations, indexes) lives next to the work, in the `.ow` folder of the project, or in the application data for what is not about one project. It is derived or auxiliary: losing it must never mean losing the user's documents.
3. Nothing leaves the computer unless the user asks for it: document text goes to the chosen AI provider only when a request is submitted, downloads happen only when the user clicks, and the search index and its vectors are computed locally. A local model must remain a first-class option.
4. No feature may require an account with, or a service run by, the project.

## Consequences

Privacy and portability come by default and the application keeps working offline. We give up what needs a central service (sync, sharing between machines, server-side search). Features that seem to need one are built on files or left out.

## Where it lives

[Privacy](../guide/privacy.md), [Projects and data](../guide/projects.md), the `.ow` folder ([project-file.cjs](../reference/electron/project-file.cjs.md)).
