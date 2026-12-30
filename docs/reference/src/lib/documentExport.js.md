# src/lib/documentExport.js

Source: [`src/lib/documentExport.js`](../../../../src/lib/documentExport.js)

Print and exports of a document, shared by the File menu (the active tab, [hooks.md](../hooks.md)) and the context menu of the explorer (`runFileCommand` in [App.jsx](../App.jsx.md): any Markdown file, open or not).

- `runExportCommand(command, editor, { documentPath, name }, onStatus)`: `print`, `export-docx`, `export-pdf` or `export-markdown-embedded` on the document of `editor`, reporting the outcome.
- `detachedEditor({ content, contentType }, documentPath)`: an editor outside the page, with the schema of [documentSchema.js](documentSchema.js.md), for a file that is not open in a tab. The caller destroys it.
