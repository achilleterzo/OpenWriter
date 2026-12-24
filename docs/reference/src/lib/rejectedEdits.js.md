# rejectedEdits.js

Source: [`src/lib/rejectedEdits.js`](../../../../src/lib/rejectedEdits.js)

The assistant's edits that the user rejected, per document. Rejecting puts the old text back, but the assistant does not know: on the next request it can read the document, find the "old" text and make the same edit again. This module remembers the rejections so that it cannot.

- `createRejectedEdits(storage, key, now)`: a store of rejections `{ before, after, at }` per document key (`list`, `add`, `clear`). `before` is the text that came back (empty if the assistant had added something), `after` the text that was rejected (empty if it had removed something). Duplicates are merged, at most 40 per document are kept, and entries older than 30 days are dropped. `storage` is anything with `getItem`/`setItem` (the app uses its preferences, see [rejectedStore.js](rejectedStore.js.md)); `null` keeps them in memory only.
- `conflictWith(list, { find, replacement, current, insert })`: would this edit redo a rejected one? Yes when the new text contains the rejected text (or is a substantial part of it, from 20 characters) and the document does not already have it, or when it removes a text the user had put back after rejecting a removal (not for insertions). Texts are compared without Markdown syntax, spacing or case, and anything shorter than 8 characters is ignored.
- `rejectionsNote(title, list)`: the text added to the assistant's context, listing what the user rejected in that document.

The editing tools in [aiTools.js](aiTools.js.md) (`replace_text`, `insert_text`, `replace_document`) call `conflictWith` and refuse with an explanation; the parameter `allow_rejected: true` lets the assistant repeat the call when the user asks for exactly that edit again.

Test: `tests/rejected-edits.test.cjs`.
