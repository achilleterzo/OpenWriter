# mcpRequests.js

Source: [`src/lib/mcpRequests.js`](../../../../src/lib/mcpRequests.js)

The requests that arrive from the MCP server — an external agent, through the bridge of the main process ([mcp-bridge.cjs](../../electron/mcp-bridge.cjs.md)) — are run here, with the same tools as the internal assistant ([aiTools.js](aiTools.js.md)), so with the same rules: the changes stay in the editor, marked for the user to accept or reject, undoable with Ctrl+Z, and nothing is written to the file until the user saves.

`handleMcpRequest({ tool, args }, deps)`:

- `open_project`: opens the given folder in the application before anything else, since it needs no project open and no document; it reports which project was opened and saves the current session first (through `openProject` of the workspace).
- `ask_agent`: starts a chat of the built-in assistant with the prompt as a normal user request (a new chat unless `newChat` is `false`), signed with the `agent` name the caller gives (60 characters at most, "an external agent" by default), through the `askAgent` dependency of [App.jsx](../App.jsx.md). It answers once the message is saved, with the chat id and the index of the message, so the agent can follow the work with the server's `list_chats` / `read_chat`; the answer itself arrives in the app, not to the agent.
- it then checks the document given by the agent (`authorizeDocument`): a project document, a document linked to the project or one already open in the editor, also outside the folder; anything else, or a relative path with `..` or `.ow`, is refused before opening or touching anything;
- `open_document`: a document of the project, or the absolute path of a file outside it, which must be a document (`.md`, `.txt`, `.docx`, `.pdf`): it is the only way for an agent to bring a file into the active workspace, and the user sees it open in a tab;
- `read_open_document`: the text the user sees right now (unsaved changes and edits waiting for review included), in chunks, with the number of edits to review;
- `dirty_documents`: the JSON of the unsaved text of the documents open in the editor, `[{ path, text }]`, which the server's `search_files` searches instead of the older files on disk; it is asked before every search and silently skipped when it fails;
- the edit tools: a document that is not open is opened in a tab first; the previous version goes to the history before the edit (at most once a minute per document); when the edit is done the tab of the document comes to the front and the status bar says that an agent proposed changes.

Called from [App.jsx](../App.jsx.md) when the main process forwards a request (`onMcpRequest`), answering with `answerMcp`.

`save_web_reference` and `refresh_web_reference` (from an external agent, saved as `agent`) run through [webReferences.js](webReferences.js.md) in the background browser tab; they need the editing-by-agents setting like the other writing tools.

Browsing (`BROWSING_TOOLS`: `web_search`, `web_open`, `browser_read`, `browser_follow_link`, `browser_screenshot`) runs through the assistant's own tool runner ([aiTools.js](aiTools.js.md)) with only the web group on, and only when the project's "Web browsing" switch allows it (project `ai.tools.web`, otherwise the general one); otherwise it answers that browsing is off. Only the tool's own arguments are kept (`BROWSING_ARGUMENTS`, `outline` included for `browser_read`): the agent never picks a tab, every call goes to its working tab (`getBrowser` with `mcp: true`, [App.jsx](../App.jsx.md)), created hidden on the first `web_open` or `web_search`. With `user_tab`, `browser_read` and `browser_screenshot` work on the web tab the user has in front (`getBrowser({ userTab: true })`): when Web isolation holds the user is asked first (`confirmAgentTabAccess`, a dialog in the main process; "Allow for this page" is remembered in `allowedPages` while that tab keeps the same address), otherwise it is used directly; either way the status bar says that an agent read or captured the tab. `browser_screenshot` returns JSON `{ text, images }` that the server turns into image content.

`open_project` from an agent: a project the agent **created** (`created`) joins the active workspace like any new project; one it only **opened** is opened with `join: false` and registered as a temporary member of the active workspace (the user adds or ignores it), and stays visible to that agent ([mcp-server.cjs](../../electron/mcp-server.cjs.md)).
