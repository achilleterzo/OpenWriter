# documentSchema.js

Source: [`src/lib/documentSchema.js`](../../../../src/lib/documentSchema.js)

The extensions that decide how a document is read from Markdown and written back.

`documentExtensions({ resolveSource, linkTitle })` returns them, document link included. The document pane adds its interface extensions (notes, bookmarks, search, pending changes…) after this list. `resolveSource` turns an image source into an address the page can load; `linkTitle` is the tooltip of a link.

`tests/document-round-trip.test.cjs` builds an editor without a window from the same list, so an extension that affects the file belongs here, not in the component. The example documents are in `tests/fixtures/documents/`: what a Markdown reader renders from the saved file must match what it renders from the original, and a second save must change nothing.
