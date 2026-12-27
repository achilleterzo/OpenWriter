# electron/project-cache.cjs

Source: [`electron/project-cache.cjs`](../../../electron/project-cache.cjs)

Local cache of what is needed to draw the projects list and the Home: name, icon, whether the folder is there, the search options, saved web pages and sub-projects. Projects can live on different disks, some mechanical, external or on the network: reading all of them at startup wakes them one by one and, if done by the main process, blocks it.

Stored in the Electron user data directory as `project-cache.json` and `project-icons/<hash>.<ext>` (PNG icons reduced to at most 256 px; SVG and animated icons are copied as they are). It can be deleted: it is rebuilt at the next start, reading every project once.

A project's disk is read only, and always in another thread ([project-reader.cjs](project-reader.cjs.md)):

- the first time it is seen;
- when it is opened, or its settings or icon are changed in the app;
- with Refresh in the Home (all listed projects and their known sub-projects);
- once per session if it was marked missing (a disk plugged back in).

So a name or an icon changed outside the app, or a new sub-project inside a project that is not open, appears after opening that project or after Refresh. Searching and reading other projects still check the disk every time (`look`), in the other thread: a project that has just stopped sharing must not show up. A search therefore waits for the disks it covers, without blocking the application.

- `entry(directory)`: what is known (`{ name, missing, searchIndex, shared, web, icon }`), without waiting; a project never seen answers as unknown (no name, not indexed, not shared) while it is read, and `onChange` tells when it arrives. A missing folder keeps the last name and icon.
- `ready(directory)`: the same, waiting for the first read. The complete Home graph uses it.
- `refresh(directory)`: reads the project again.
- `icon(directory)`: the cached icon as a `data:` URL, or `null`.
- `owners(directory)` / `scanOwners(directory)`: the remembered sub-projects, and a new scan for them.
- `look(directory)`: reads the options, web pages and folder marks now, and updates the entry; requests made together for the same project share one read.
- `references(directory)`, `outdated(directory, items)`: the other reads of a search, passed to the reader.
- `forget(directory)`: drops a removed or moved project.
