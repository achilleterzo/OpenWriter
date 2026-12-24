# AgentTabAccessDialog.jsx

Source: [`src/components/AgentTabAccessDialog.jsx`](../../../../../src/components/AgentTabAccessDialog.jsx)

The window of the pages and domains where external agents may look at the user's tab without asking ([agentTabAccess.js](../../lib/agentTabAccess.js.md)), opened by "Manage…" under Web isolation in the Permissions section ([AssistantToolsSettings.jsx](AssistantToolsSettings.jsx.md)), so that a long list does not stretch the settings page.

- **Allow in advance**: a kind (Domain or Page) and a field. A domain can be written as a name (`example.com`) or as an address, whose host is taken; a page is an address, `https://` when the scheme is missing. Under the field a hint says how the entry will be saved when that differs from what was typed, or that it is not valid (`normalizeAgentTabEntry`).
- **Search**: filters the entries by any part of the text (case ignored), with "N of M shown"; without a filter, the totals of domains and pages.
- The list, in alphabetical order and scrolling on its own, with the kind of each entry and a button to remove it.
- Esc, the close button or a click outside close it; `onChange` gives the updated permissions to the section, which shows the totals.
