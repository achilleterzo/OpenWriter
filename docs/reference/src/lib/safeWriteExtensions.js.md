# safeWriteExtensions.js

Source: [`src/lib/safeWriteExtensions.js`](../../../../src/lib/safeWriteExtensions.js)

Corrections to tiptap's Markdown where opening and saving a document lost or changed its text.

- `DocumentMarkdown`: the Markdown extension, with the byte order mark removed before reading (with it, front matter was read as a title).
- `SafeCode`, `codeDelimiters`: inline code keeps its exact CommonMark content, including leading and trailing spaces and tabs. It is written between a run of backticks that the text does not contain, with one padding space per edge when CommonMark would otherwise strip or merge it.
- `SafeCodeBlock`: the fence is longer than any matching fence inside the block, and a tilde fence is used when the info string contains a backtick.
- `SafeTable`: every `|` inside a cell is escaped.
- `RawTable`, `overflowingTable`: a table with a row that has more cells than the header stays raw text, because the editor would drop the extra cells. Rows are counted in linear time using the same unescaped-pipe rules as GFM tables.
- `escapeBlockStarts`: text of a paragraph that at the start of a line would become a title, a list, a rule or a table is escaped. Inline HTML is left as it is.
- `LinkDefinition`: reference definitions (`[name]: address`, also `[//]: # (…)` comments) stay in the file.

Two related rules live elsewhere: HTML entities stay as written ([rawMarkdownExtensions.js](rawMarkdownExtensions.js.md)), and the continuation lines of a list item are indented ([listItemExtension.js](listItemExtension.js.md)).

What may still change on saving is the way of writing, not the text: list and rule markers, table padding, Setext titles and indented code (written with `#` and fences), reference links (written inline, the definition stays), line endings (LF).
