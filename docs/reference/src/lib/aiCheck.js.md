# src/lib/aiCheck.js

Source: [`src/lib/aiCheck.js`](../../../../src/lib/aiCheck.js)

`aiCheckRequest(extra)` builds the chat request of the "how AI-like is the text" check: the text for the model (it must read the whole document and record the score with `set_ai_score`) and a hidden attachment, so the chat shows a pill instead of the request. Used by the toolbar button (`requestAiCheck` in App.jsx) and by the `/ai-check` command ([chatCommands.js](chatCommands.js.md)); the optional `extra` is the user's own text, kept visible under the pill (`attachment.extra`) and appended to the request as context.
