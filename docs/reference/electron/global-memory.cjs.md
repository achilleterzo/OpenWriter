# electron/global-memory.cjs

Source: [`electron/global-memory.cjs`](../../../electron/global-memory.cjs)

What holds beyond a single project, in the application data (`global-memory/.ow/memory.json`), with the same life cycle as the project memory ([memory-store.cjs](memory-store.cjs.md)): current, proposed, superseded, rejected. Entries have no linked files.

**Workspaces** (see [design/workspaces.md](../../design/workspaces.md)): an entry is created in the active workspace and is seen there and under "All"; `workspace: ''` holds everywhere (the default under "All"). Entries of a deleted workspace are seen only under "All".

- `globalMemoryDirectory(dataDirectory)`.
- `createCombinedMemory({ project, dataDirectory, workspaces })` → `{ list, add, propose, update, remove }`: both memories as one. Global entries carry `scope: 'global'`, `workspace`, `workspaceName`. `add` and `propose` take `scope: 'global'` (a proposal replacing a global entry goes there by itself) and do not propose what the other memory already says. `update(id, { scope })` moves a current or proposed entry between the two; `{ everywhere }` widens or narrows a global one.

In the app and in the MCP server, the assistant and the agents read the global entries of the active workspace and can only propose new ones. The assistant receives them in a block of their own (at most 4000 characters, after the project's 10000).
