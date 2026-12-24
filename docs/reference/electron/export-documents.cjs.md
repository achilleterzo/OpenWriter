# electron/export-documents.cjs

Source: [`electron/export-documents.cjs`](../../../electron/export-documents.cjs)

Puts several Markdown (or text) documents of the project together into **one new PDF or Word file**, for the assistant tool `export_documents` ([aiTools.js](../src/lib/aiTools.js.md)).

`createDocumentExporter({ resolvePath, renderPdf, renderDocx })` → `exportDocuments({ files, output, title?, pageBreaks = true })`:

- `files`: at most 60 `.md`, `.markdown` or `.txt` documents, relative to the project root, in the order they must appear; `output`: a new `.pdf` or `.docx` path inside the project (never overwrites; missing folders are created). Paths go through `resolvePath` (the project tools' rules: nothing outside the project, nothing in `.ow`, no reference folders).
- Each file is read from disk (unsaved edits in open tabs are not included), loses its front matter, has its images embedded as `data:` URIs ([markdown-embed.cjs](markdown-embed.cjs.md)) and is converted with `marked` (GitHub-flavoured). The HTML is cleaned of scripts, frames, styles, event handlers and `javascript:` links.
- With `title`, the first page holds only the title. Between documents there is a page break: an empty `div` with `page-break-after: always`, understood by both the print window (PDF) and html-to-docx, which does not know `page-break-before`. `pageBreaks: false` runs them one after the other.
- `toc: true` adds a table of contents after the title: the headings (levels 1–3) of all the documents, as links to the headings (`toc-<file>-<n>` ids), titled `tocTitle`, indented by level; no page numbers (the PDF print does not know them). It has its own page when page breaks are on.
- `absoluteOutput` replaces `output` when the user chose the file with the system save dialog (the file may be outside the project and an existing one is overwritten, after the dialog's own confirmation).
- Result: `{ path, absolute, tocEntries, files, embeddedImages, missingImages }`. Links between the documents and heading anchors are not rewritten.

The same exporter serves the dialog [ExportDocumentsDialog.jsx](../src/components/pages/ExportDocumentsDialog.jsx.md) (File > Export several documents…), through `document:export-candidates` (the project's Markdown and text files, relative paths) and `document:export-documents`.

`main.cjs` supplies `renderPdf` (the hidden print window of the PDF export) and `renderDocx` (html-to-docx), and exposes it as `tools:export-documents`.
