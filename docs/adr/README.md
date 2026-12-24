# Architecture decision records

[Back to the technical documentation](../README.md)

An ADR records one decision that constrains the future work of whoever touches the project: what was decided, why, what was given up, and what follows. The code says *what* the program does; an ADR keeps the *why*, so that the same question is not reopened months later without knowing that it was already answered.

The first records are **postulates**: the principles the project is built on, written down so that a new feature can be checked against them. Later records are ordinary decisions. A decision may never contradict a postulate; if it has to, it supersedes the postulate with its own record, which says so.

## Index

| # | Title | Status |
|---|---|---|
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-local-first-plain-files.md) | Local first: the user's data is plain files on their computer | Accepted |
| [0003](0003-markdown-documents-belong-to-the-user.md) | Markdown is the native format and the documents belong to the user | Accepted |
| [0004](0004-the-user-decides.md) | The user decides: agent work is reviewable and reversible | Accepted |
| [0005](0005-least-privilege-for-agents.md) | Agents get the least access that does the job, and the user grants more | Accepted |
| [0006](0006-temporary-files-temp-prefix.md) | Temporary files of the assistant are marked `temp~` | Accepted |
| [0007](0007-outside-paths-provisional-references.md) | Paths outside the project: provisional approval, references, copy in | Accepted |
| [0008](0008-documentary-context-compaction.md) | Context compaction through a session state document | Accepted |
| [0009](0009-preserve-outside-file-before-replacement.md) | Preserve an outside version before replacing a file | Accepted |

## Format

One file per decision, numbered in order and never renumbered: `NNNN-short-title.md`. A record is short and has these parts.

- **Status**: `Proposed`, `Accepted`, `Superseded by NNNN` or `Deprecated`. Only the status of an accepted record changes afterwards; the rest is not rewritten, a new record supersedes it.
- **Context**: the situation and the forces at play, in a few lines.
- **Decision**: what was decided, as a rule one can check against.
- **Consequences**: what becomes easier, what becomes harder, what is given up.
- **Where it lives** (optional): the code and the pages that put the decision into practice.
