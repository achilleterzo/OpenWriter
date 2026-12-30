
# TextFindBar.jsx

Source: [`src/components/TextFindBar.jsx`](../../../../../src/components/TextFindBar.jsx)

Find and replace on a text field, for the text reader ([TextPane.jsx](TextPane.jsx.md)) and the Markdown source view ([DocumentPane.jsx](DocumentPane.jsx.md)). It shows the bar of [FindPanel.jsx](FindPanel.jsx.md) and searches the text with [textSearch.js](../../lib/textSearch.js.md): the matches (`onMarks`) are highlighted behind the field of [SourceEditor.jsx](SourceEditor.jsx.md), the current one is revealed (`onReveal`), and a replacement is written into the field (`getTextarea`, `writeTextarea` of [textFormat.js](../../lib/textFormat.js.md)) so that Ctrl+Z undoes it, with `onText` as the fallback. `skip(text)` gives the stretches never to match; with `readOnly` nothing is replaced. A new search starts from the first match; the status shows "n of total" (with "+" when the 5000 matches limit was reached); an invalid expression is marked in red.
