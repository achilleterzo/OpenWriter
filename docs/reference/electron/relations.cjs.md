# electron/relations.cjs

Source: [`electron/relations.cjs`](../../../electron/relations.cjs)

The explicit relations between the files of a project. Nothing is guessed: only Markdown links (inline and reference definitions; images and code are ignored), what a line says right before a link ("superseded by", "supersedes", "builds on", "amends", "applies", "exception to", and the Italian forms), a decision cited by number ("Superseded by ADR 0012", looked up in the same folder) and the files linked to memory entries. Links to the web or outside the project are ignored.

The data is derived from the files when asked, and a file is read again only if its date or size changed. It does not depend on the search index, which can be off, and works in the MCP server with the app closed. At most 5000 documents of up to 1 MB are examined; hidden folders, `.ow`, `.git`, `node_modules` and the folders excluded from search are skipped (unless the file asked about is inside one).

- `parseLinks(text)`, `resolveTarget(from, target)`.
- `relationsOf(root, path, { excluded, memories })` → `{ path, exists, links, backlinks, memories, truncated }`.
- `formatRelations(relations)`: the text of the `related_documents` tool.

The tool is offered to the assistant (group "Project files") and to the agents, through `related` of [project-tools.cjs](project-tools.cjs.md).
