---
# pageOutline.js

Source: [`src/lib/pageOutline.js`](../../../../src/lib/pageOutline.js)

---

The outline of a web page, so that an agent can capture one part of it without knowing the page's code: `browser_read` with `outline=true` ([aiTools.js](aiTools.js.md), and the MCP tool of the same name, [mcp-server.cjs](../../electron/mcp-server.cjs.md)) lists the parts, and the selector of one of them goes to `screenshot_browser` / `browser_screenshot` ([page-capture.cjs](../../electron/page-capture.cjs.md)).

- `pageOutline()` runs inside the page (`OUTLINE_SCRIPT` is its source, so it uses nothing from outside). It lists, in document order, the visible containers — `header`, `nav`, `main`, `section`, `article`, `aside`, `footer`, `form`, `table`, `figure`, `dialog` and the ARIA landmarks — and the headings `h1`–`h3`, at most 120 (the rest is counted in `more`). A heading that is already the label of its part is not repeated. Each item has its nesting `depth`, `tag`, `label` (`aria-label` or `aria-labelledby`, the caption of a table or figure, otherwise its first heading), size in CSS pixels and `selector`: a unique id if there is one, otherwise the shortest path from the bottom (tag, first readable class, `:nth-of-type` among siblings) that matches that element and nothing else, stopping at an ancestor with a unique id.
- `formatOutline(target, outline, warning)`: the text for the model, one indented line per part with its selector (tested in `tests/mcp-web-tools.test.cjs`).
