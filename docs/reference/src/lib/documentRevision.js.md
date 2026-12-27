# src/lib/documentRevision.js

Source: [`src/lib/documentRevision.js`](../../../../src/lib/documentRevision.js)

`documentRevision(text)`: a short code of a text (length and two FNV-1a passes) that changes when any character changes. [mcpRequests.js](mcpRequests.js.md) returns it with `read_open_document`, and [aiTools.js](aiTools.js.md) refuses a `replace_document` whose `base_revision` no longer matches the document in the editor.
