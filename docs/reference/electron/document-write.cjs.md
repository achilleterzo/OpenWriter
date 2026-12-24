# electron/document-write.cjs

Source: [`electron/document-write.cjs`](../../../electron/document-write.cjs)

`writeDocument(file, markdown, { keepPrevious, keepWhenNotExternal, mustKeepPrevious, expectedContent })`: how a Markdown document of the user is written (`document:save-markdown` in [main.cjs](main.cjs.md)). The shared preservation rule treats an unknown expected text as outside content and runs before replacement.

- **Atomic, normally**: it goes through [`writeFileAtomic`](atomic-write.cjs.md), so a crash or a power cut halfway does not leave a truncated document. If the final rename stays blocked after the retries (antivirus, sync client…), `writeFileAtomic` writes in place as a last resort: the work is not lost, but that one write is not atomic.
- **Outside edits are kept**: if the file on disk differs from the text about to be written (another program or an agent changed it while the editor held other edits), its content is first passed to `keepPrevious`, which stores it in the document history. `expectedContent` closes the race between the conflict check and the write. With `mustKeepPrevious`, a failure is reported and the file is left untouched; this is used for an external version detected after conflict resolution and for Save As over an existing file. Ordinary automatic versions remain optional.
- **Symbolic links**: the real file is written, because the atomic rename would otherwise replace the link with a regular file.

Returns the path actually written.

`diskConflict(file, expected, markdown)`: the check done *before* writing. `expected` is the content the app believes is on disk (the `synced` base of the tab). If the file differs from it, and also from what is about to be written, another program changed it after the app last read or wrote it: it returns the disk text, and `document:save-markdown` writes nothing and answers `{ conflict: true, content }` so the editor can merge that text (see [externalChanges.js](../src/lib/externalChanges.js.md)). Without `expected` (a restored draft, a new document, Save As) or without a file there is nothing to compare. This closes the window in which the watcher ignores events (2.5 s after the app's own save).

`document:save-markdown` also takes `returnContent` (answers `{ path, content }`, the text as written) and `expectedContent`. Tested in `tests/document-write.test.cjs`.
