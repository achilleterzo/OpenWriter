# merge3.js

Source: [`src/lib/merge3.js`](../../../../src/lib/merge3.js)

Three-way merge of block sequences (paragraphs, headings, lists…). A pure function, with no editor and no files: it is the base of the planned handling of a document that changes on disk while it has unsaved edits in the editor.

`merge3(base, mine, theirs, equal)`:

- `base` — the document the last time the app and the disk agreed; `mine` — the editor now; `theirs` — the disk now. `equal` compares two blocks (`===` by default; `a.eq(b)` for editor nodes).
- A stretch changed on one side only is taken from that side; changed in the same way on both, kept; changed differently on both, a **conflict**. Nothing is lost: in a conflict the result keeps the editor's version and reports the disk's too.
- Two changed stretches with no unchanged block between them count as one stretch (cautious: one conflict too many rather than a wrong merge).

Returns `{ merged, conflicts, fromTheirs, identical }`: the merged blocks; for every conflict the range of `merged` holding the editor's version and the `base`, `mine` and `theirs` blocks of that stretch; the stretches taken from the disk (with their range in `merged` and the editor blocks they replace, `mineFrom`–`mineTo`, which conflicts report too); and whether editor and disk already agree.

The blocks are matched with Myers' algorithm, whose cost follows the number of differences, not the length (a long document with a few scattered edits is instant). Beyond 1,500 differences it falls back to an LCS matrix of at most 4,000,000 cells, and past that the stretch counts as changed.

Tested in `tests/merge3.test.cjs`.

`matchSequences(a, b, equal)` is the same block matching, exported: for each index of `a`, the index of `b` it matches (or -1). The review plugin uses it to find the changed intervals of a document, so two far-apart changes stay two reviews.
