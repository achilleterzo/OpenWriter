# 0007. Paths outside the project: provisional approval, references, copy in

Status: Accepted · 2026-12-15 · Applies [0005](0005-least-privilege-for-agents.md)

## Context

A connected service (MCP) does not always export a file where the assistant asked: it writes where it can, often outside the project. The assistant then needs to read that file and, usually, bring it into the project. Binary files are the hard case: `read_file` reads text, `create_file` writes text, and references are read-only, so there was no way to move an image from outside to inside.

## Decision

1. **Approval, provisional.** When the assistant asks for an absolute path outside the project that is not already covered, the user is asked to allow that folder. The question names the folder. Refusing is final until the user asks again.
2. **It becomes a reference.** An approved folder is added to the references (read-only, `@name/…`), marked **provisional**: it is removed when the project is closed, unless the user keeps it. It is visible in the References list and can be removed at any time.
3. **Copy, never move.** `copy_file` brings a file or a folder into the project from a reference, an approved path or another place of the project. The original is untouched and an existing destination is never overwritten. The cap is 500 files and 200 MB per call; symbolic links and `.ow` are skipped.
4. References stay read-only. Nothing outside the project is ever written, moved or deleted by the assistant.

## Consequences

The assistant can finish the job without asking the user to copy files by hand, and each widening of its reach is a visible, short-lived grant. The folder approved is the folder of the file, so its siblings become readable; the dialog shows the exact path for that reason. A provisional reference is indexed while it exists, which can be costly for a big folder.

## Where it lives

`approveOutsidePath`, `dropProvisionalReferences` and `tools:copy-path` in [main.cjs](../reference/electron/main.cjs.md), [project-references.cjs](../reference/electron/project-references.cjs.md), the References list of the file explorer.
