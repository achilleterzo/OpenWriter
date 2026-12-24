---
# webIsolation.js

Source: [`src/lib/webIsolation.js`](../../../../src/lib/webIsolation.js)

---

Web isolation: whether the browser tabs opened by the agents (the built-in assistant and the external agents through MCP) use a separate browser session, without the user's cookies, sign-ins, site data and saved passwords.

- `BROWSER_PARTITION` (`persist:openwriter-browser`, the user's tabs, kept on disk) and `AGENT_PARTITION` (`openwriter-agent`, in memory: forgotten when the application closes). The main process accepts only these two partitions for a `<webview>` ([main.cjs](../../electron/main.cjs.md)).
- `WEB_ISOLATION_PREFERENCE` (`openwriter.webIsolation`): the general choice, from Settings → Permissions ([AssistantToolsSettings.jsx](../components/pages/AssistantToolsSettings.jsx.md)); anything but `'off'` means on, so it is on by default. `generalWebIsolation()` reads it ([preferences.js](preferences.js.md)).
- `resolveWebIsolation(choice, general)`: the project's `ai.webIsolation` (`'on'`, `'off'`, or `''` to follow the general choice, [project-file.cjs](../../electron/project-file.cjs.md), [ProjectSettings.jsx](../components/pages/ProjectSettings.jsx.md)) wins over the general one.
- `webIsolationNow(api)`: the choice that holds now, read from the open project's settings; [App.jsx](../App.jsx.md) asks it each time an agent opens or reuses a tab, so changing it takes effect at the next page the agent opens (a working tab in the other session is replaced).
