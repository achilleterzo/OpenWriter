# externalChanges.js

Source: [`src/lib/externalChanges.js`](../../../../src/lib/externalChanges.js)

Glue between the editor and [merge3.js](merge3.js.md) for a document that changes on disk while the editor holds unsaved edits.  Used by `reloadChanged` in `App.jsx`.

- `mergeExternalChange(editor, baseMarkdown, theirsMarkdown)`: reads the base and the disk text with the editor's own Markdown reader (`editor.markdown.parse` and the schema), takes the editor's current top-level blocks, and merges the three with `merge3`, comparing blocks as nodes (`node.eq`). It returns the `merge3` result, or `null` when there is no base or a text cannot be read.
- Nodes, not text, because the Markdown the editor writes can differ from the file without any real edit (spacing, `*` or `_`, list numbering): a line diff would see changes that are not there.

- `applyExternalMerge(editor, result, track)`: puts into the editor what comes from the disk — the stretches changed only there and, in conflicts, the disk's version in place of the editor's — in one transaction run through `track` (`trackEdit`). Each stretch stays marked for review with the editor's previous text pending: Accept keeps the disk version, Reject restores the editor's. Stretches changed only in the editor are not touched. Returns `{ applied, conflicts }`, or `null` if it could not apply (the editor is left as it was).

**The base** is the `synced` field of a tab: the file content the last time the app read or wrote it. It is set when a Markdown document is opened (`createTab`), when a clean tab reloads an outside change, and at every save (`markSaved`, from the `content` that `document:save-markdown` returns when asked with `returnContent`: the text as written, with embedded images already moved to files). A draft restored from the session has no `synced`, so it cannot be merged.

After merging, `reloadChanged` moves `synced` to the disk content, so the next outside change merges against what the editor has now seen.

Tested in `tests/external-changes.test.cjs`: the merge with a stand-in editor, the application with real ProseMirror states.
