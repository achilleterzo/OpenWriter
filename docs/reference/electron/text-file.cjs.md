
# text-file.cjs

Source: [`electron/text-file.cjs`](../../../electron/text-file.cjs)

Reading and saving of any text file for the text reader ([TextPane.jsx](../src/components/pages/TextPane.jsx.md)): code, configuration, logs, data. The file is read and written without being interpreted, and without changing anything beyond what the user edits.

- `decodeText(buffer)` → `{ text, eol, bom, encoding }`: the encodings of [text-encoding.cjs](text-encoding.cjs.md), and `encodeText` puts the same one back; the line ending is detected (`lf` or `crlf`, the prevalent one) and the text is normalized to LF, because the text field only has one kind. A binary file, or UTF-8 with damaged bytes (saving would lose them), is refused with `code: 'NOT_TEXT'`.
- `encodeText(text, { eol, bom })` puts back the line endings and the signature: with the same text the file is identical byte for byte.
- `readTextFile(file, { limit })` refuses a file over `TEXT_LIMIT` (1 MB, `TEXT_TOO_LARGE`): the text field is a plain `textarea` with a mirrored column of lines, which stays comfortable up to about that size.
- `writeTextFile(file, text, options)` writes atomically ([atomic-write.cjs](atomic-write.cjs.md)) and passes the permissions of the old file to the new one, so an executable script stays executable. A different file on disk is first passed to `keepPrevious` using the shared preservation rule; an unknown `expectedText` is treated as outside content. If that copy fails, no write happens. `forceKeepPrevious` applies the same protection to Save As over an existing file.
- `newTextFileName(name, { reserved })`: the name of a new text file created by the user from the file explorer. Without an extension it becomes `.txt`; any other extension is kept unless it is binary or in `reserved` (the main process passes images, DOCX and PDF), which throws `BINARY_TYPE`. An empty name, one that starts or ends with a dot (a dotfile would stay hidden in the tree) or has `\ / : * ? " < > |` throws `INVALID_NAME`.
- `isBinaryName(name)`: known binary extensions (archives, executables, media, office files, fonts, databases). The file tree marks as openable every file that is not of such a type; a file that turns out not to be text says so when opened.

An unreadable or binary destination, or damaged UTF-8, stops the save with the same warning as a failed history copy. The text in history uses LF without a BOM. Tested in `tests/text-file.test.cjs` and `tests/document-save.test.cjs`. [main.cjs](main.cjs.md) uses the reader in `text:open` and the Open dialog and delegates `text:save` to `document-save.cjs`.
