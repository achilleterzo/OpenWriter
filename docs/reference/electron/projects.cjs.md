# electron/projects.cjs

Source: [`electron/projects.cjs`](../../../electron/projects.cjs)

Persistent list of known working directories (projects), stored by the main process in the Electron user data directory as `projects.json` as `[{ path, openedAt }]`, most recent first, capped at 100 entries.

- `touch(project)`: registers a project on open/create or moves it back to the top; entries are deduplicated case-insensitively through resolved paths.
- `remove(project)`: drops an entry.
- `replace(from, to)`: a project has been moved: the entry changes path and keeps its place in the list.
- `createProjectsStore({ filePath, describe })`: `describe(directory)` returns `{ name, missing }`. The main process passes the [project cache](project-cache.cjs.md), so `list()` does not read the projects' disks; without it (the MCP server, the tests) every call reads them.
- `list()`: entries with folder-name display, `openedAt`, and a `missing` flag when the folder no longer exists (moved or deleted); missing entries stay in the list until removed there.


The name of each project in the list is the one chosen in the project settings (`name` in `.ow/project.json`, trimmed) when there is one; otherwise the folder name (`customName(directory)` reads it; an unreadable file or an empty name falls back to the folder). It is the name the projects list, the Home graph and its results show.
