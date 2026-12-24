---
# agentTabAccess.js

Source: [`src/lib/agentTabAccess.js`](../../../../src/lib/agentTabAccess.js)

---

The permissions the user gives external agents (MCP) to look at the web tab they have in front while Web isolation is on, so that the consent dialog is not asked again ([mcpRequests.js](mcpRequests.js.md), dialog `browser:confirm-agent-access` in [main.cjs](../../electron/main.cjs.md)).

- Saved in the app preferences (`openwriter.agentTabAccess`, JSON `{ pages, domains }`, [preferences.js](preferences.js.md)): they survive a restart and hold for every project, until the user removes them in Settings > Permissions, where they can also allow some in advance ([AssistantToolsSettings.jsx](../components/pages/AssistantToolsSettings.jsx.md)). At most 200 of each.
- A page is an exact address ("Allow for this page": a different `#anchor` or query is another page); a domain is an exact host name ("Always allow on {domain}": `www.example.com` and `example.com` are different, subdomains are not included). Only http and https addresses are remembered. A permission belongs to the address, not to the tab: any tab showing it is allowed.
- `hostOf(url)`, `parseAgentTabAccess(text)` (an unreadable value counts as no permission), `readAgentTabAccess()`, `agentTabAllowed(url)`, `allowAgentTab(kind, url)` (`page` or `domain`), `revokeAgentTab(kind, value)`, and for the entries typed in the permissions window ([AgentTabAccessDialog.jsx](../components/pages/AgentTabAccessDialog.jsx.md)) `normalizeAgentTabEntry(kind, text)` (a domain from a name or an address, a page from an address with `https://` when the scheme is missing; `''` when it is not valid) and `addAgentTabEntry(kind, text)` (tested in `tests/mcp-web-tools.test.cjs`).
