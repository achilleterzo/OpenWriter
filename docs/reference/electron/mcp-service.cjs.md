# electron/mcp-service.cjs

Source: [`electron/mcp-service.cjs`](../../../electron/mcp-service.cjs)

The MCP client as the assistant sees it: it joins the store ([mcp-servers-store.cjs](mcp-servers-store.cjs.md)) and the client ([mcp-client.cjs](mcp-client.cjs.md)).

`createMcpService({ store, client, confirm })`:

- `tools(project)`: what the model is offered, `{ tools, problems }`. Each service in use (with at least one tool switched on) is a namespace with two tools only, `service__list_tools` (`query` searches names and descriptions, `tool` gives the description and schema of one) and `service__call_tool` (`tool`, `arguments`): the tools of a service reach the context only when the model asks for them. The service name is reduced to letters, digits and `_` (20 characters at most, made unique on a clash). One that is not confirmed, has no credentials or fails to start goes to `problems` and does not stop the others; one the user turned off is there as `denied`, one in use but not by the project as `not-used`. A schema over 6000 characters is cut. Listings are kept for 5 minutes per connection.
- `call(project, name, args, { autoApprove, session })`: lists or calls. Listing asks nothing. Before a call it needs the **permission to use the service**: `confirm({ server, tool, args, everyTime })` answers `once`, `session` (kept in memory for that conversation), `always`, `never` or `false`. `always` and `never` are saved by the store for the open project only; `never` turns the service off there until its settings say otherwise. `autoApprove` ("Approve for me") skips the question. A service set to "ask every time" asks at every call and offers no `session` or `always`. The text is cut at 20000 characters, and a tool error becomes an exception.
- `setPermission(project, id, 'ask' | 'always' | 'never')`: the choice made in the project settings; it also drops the permissions given for a session.
- `test(project, id)`: connects and lists the tools of a server for the settings; a project server that is not confirmed is refused.
- `check(project, id)`: like `test` but never throws: it only records the outcome (the store keeps it as `status`, see [mcp-servers-store.cjs](mcp-servers-store.cjs.md)) and returns `false` without connecting for a server that is not confirmed or lacks credentials. Every listing, from the chat or the settings, records its outcome the same way. The chat panel also shows the user the services in use that did not answer, not only the model.
- `signIn(project, id)` / `signOut(project, id)`: OAuth access for a service ([mcp-oauth.cjs](mcp-oauth.cjs.md)); the browser is opened with `openExternal`, and the tokens are saved encrypted. Before every request the access token is renewed when it is about to expire (one renewal at a time per service); a refresh the service rejects signs the service out and says to sign in again.
- `forget(key)` drops a connection after the server was edited or removed; `closeAll()`.

In `main.cjs` the `confirm` is a native dialog (service, tool, the start of the arguments) with "Only this time", "This session", "Always", "Never" and "Cancel" (also what Esc does), shown by the main process, so the interface cannot skip it. The renderer side is in [aiTools.js](../src/lib/aiTools.js.md) (`mcpTools`, `callMcp`).
