# safeWriteExtensions.js

Source: [`src/lib/safeWriteExtensions.js`](../../../../src/lib/safeWriteExtensions.js)

Corrections to tiptap's Markdown where opening and saving a document lost or changed its text.

- `DocumentMarkdown` preserves the source of a Markdown document in a non-rendered document attribute. It removes a leading byte order mark before parsing so front matter is recognised. HTML imports go through the Markdown serialiser.
- `setContent` replaces the source when loading new Markdown, including a silent reload. A whole-document `insertContentAt` from the source pane or the assistant records the new source in the same transaction. The attribute lets the editor detect changes to punctuation and spacing even when both versions produce identical blocks.
- `getMarkdown()` returns the preserved source while it is current. A visual edit clears the attribute in the same undo entry. Moving the cursor preserves it, and undo restores it.
- `SafeCode`, `codeDelimiters`: inline code keeps its exact CommonMark content, including leading and trailing spaces and tabs. It is written between a run of backticks that the text does not contain, with padding preserved from the input or added when required by CommonMark.
- `SafeCodeBlock`: the fence is longer than any matching fence inside the block, and a tilde fence is used when the info string contains a backtick.
- `SafeTable`: every `|` inside a cell is escaped. The document serialiser supplies the spacing between tables.
- `RawTable`, `overflowingTable`: a table with a row that has more cells than the header stays raw text, because the editor would drop the extra cells. Rows are counted in linear time using the same unescaped-pipe rules as GFM tables.
- `escapeBlockStarts`: text of a paragraph that at the start of a line would become a title, a list, a rule or a table is escaped. Inline HTML is left as it is.
- `escapeText`: text outside code is written with `&` as `&amp;` only where it would read as an entity, and with `_` escaped only where it is not inside a word. `<`, `>` and the other inline Markdown characters stay protected as tiptap writes them. `DocumentMarkdown` installs it on the Markdown manager of the editor.
- `LiteralMarkdown`: the Markdown of the chat field, which writes text exactly as typed, with no entities or escapes.
- `LinkDefinition`: reference definitions (`[name]: address`, also `[//]: # (…)` comments) stay in the file.

Two related rules live elsewhere: HTML entities stay as written ([rawMarkdownExtensions.js](rawMarkdownExtensions.js.md)), and the continuation lines of a list item are indented ([listItemExtension.js](listItemExtension.js.md)).

After a visual edit, the serialiser may normalise the following details of Markdown syntax: list and rule markers, table padding, Setext titles and indented code (written with `#` and fences), reference links (written inline, the definition stays), line endings (LF).
