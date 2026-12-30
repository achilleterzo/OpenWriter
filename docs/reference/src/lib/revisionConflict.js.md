# revisionConflict.js

Source: [`src/lib/revisionConflict.js`](../../../../src/lib/revisionConflict.js)

What an external agent is told when its `replace_document` is refused because the document changed after it read it.

- `rememberRead(markdown)` keeps the texts returned by `read_open_document` (the last 8, up to 2,000,000 characters each, in memory only).
- `describeRevisionConflict(baseRevision, current)` returns the changed lines since that read and the current revision. When the read is no longer kept or the differences exceed 4,000 characters it returns neither: the agent has to read again, so it cannot retry with the old text.
