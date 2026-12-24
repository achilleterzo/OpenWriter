# ExportDocumentsDialog.jsx

Source: [`src/components/ExportDocumentsDialog.jsx`](../../../../../src/components/ExportDocumentsDialog.jsx)

The window of File > **Export several documents…** (needs an open project; command `export-documents`, handled in [useDocumentFileCommands.js](../../hooks/useDocumentFileCommands.js.md) and mounted in `App.jsx`).

- Left: the Markdown and text documents of the project (`listExportCandidates`), with a search filter, a button to add one (a click, or "Add all shown").
- Right: the chosen documents in export order (at most 60): drag a row, or use the up/down arrows, to reorder; remove one or clear all.
- Options: PDF or Word, table of contents, each document on a new page, an optional title for the first page.
- "Export…" asks where to save with the system dialog (`exportDocuments`) and builds the file with [export-documents.cjs](../../../electron/export-documents.cjs.md); the status bar then reports the file. Unsaved edits of open tabs are not included.
