# electron/text-encoding.cjs

Source: [`electron/text-encoding.cjs`](../../../electron/text-encoding.cjs)

Which encoding a text file has, and how to put it back when saving. Used by the text viewer ([text-file.cjs](text-file.cjs.md)), the assistant's `read_file`, the search in files and the search index.

- `decodeBytes(buffer)` → `{ text, encoding, bom, lossy? }`, or `null` for a binary file. Recognised: UTF-8 (with or without BOM); UTF-16 LE and BE, by their BOM or, for Latin text, by the alternate null bytes; Windows-1252, when the bytes are not UTF-8 and have no control characters or bytes undefined in that code page. UTF-8 with a few damaged bytes is not read as Windows-1252: it comes back with `lossy: true`.
- `encodeString(text, encoding, bom)` → `Buffer`. Windows-1252 cannot hold every character: it throws `code: 'UNENCODABLE'` rather than lose or convert them, and the user can switch the file to UTF-8 from the status bar.

The Markdown editor is not covered: it still reads documents as UTF-8.
