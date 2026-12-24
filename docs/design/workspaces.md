# Workspaces (design)

Status: implemented, in the three phases the plan set: (1) data and filtering, with the MCP tools; (2) the interface: selector, create/edit dialog, project list and Home, opening confirmation, temporary members; (3) one arrangement of the graph per workspace. This page describes the model, the rules and the code as it stands; the reference pages under `docs/reference/` describe each module in detail, and the user-facing page is [Workspaces](../guide/workspaces.md).

## Goal

A **workspace** is a named set of projects that acts as a **filter**: the project list, the Projects Home (graph and search) and the knowledge that the assistant and the external agents can reach are limited to the projects of the active workspace. It reduces noise (more precise searches), keeps unrelated work out of an agent's context, and gives a way to keep, for example, a book series apart from client work.

Not a goal: isolation. A workspace limits what the assistant and the agents *receive*; it does not stop an agent from opening another folder with `open_project`, nor another program from reading `knowledge.db`. The guide and the README say so.

## Model

- **All** (`all`) is the built-in workspace and is virtual: every project of the list (`projects.json`). It is not written in `workspaces.json`, cannot be renamed or deleted, and it is what the application does with no filter.
- **A workspace** is `{ id, name, projects: [absolute paths] }`, per user (never inside a project). A project can belong to several workspaces. Projects are identified by path, like everywhere else. Ids are random (`node:crypto`); a name is flattened to one line and cut to a maximum length, and `all` is reserved.
- **The active workspace** is one at a time for the whole application (it has a single window, and a second window shares the filter). It is a filter, not a mode: switching never closes tabs or the open project.
- **Temporary members** are the projects an agent opened while a workspace was active. They are shown, marked, until the user adds or ignores them, the workspace changes, or the application restarts.

Membership is by directory, compared with `samePath` (case and separator insensitive on Windows). A member whose folder is gone stays a member: it is marked as missing in the list (`item.missing`, from `projects.json`) and left out of the graph.

### Files


| File                              | Content                                                                           |
| --------------------------------- | --------------------------------------------------------------------------------- |
| `workspaces.json` (in `userData`) | the definitions: `{ workspaces: [{ id, name, projects }] }`                       |
| `workspace.json` (in `userData`)  | the last open project *and* the filter: `{ project, active, temporary: [paths] }` |


Both are read from disk **at every call** and written with `writeFileAtomic`: the MCP server is a separate process, and a change made in the app (or by an agent) must be seen at once, with no cache to invalidate. Every write merges its own field into the object it read (`project`, `active`, `temporary`), so the fields never erase each other.

- `active` is an existing id, or `all` — also when the id it names has been deleted. A missing value, or `all`, means no filter, so nothing had to be migrated.
- `temporary` is cleared at startup by the first window (`clearTemporary()`): what an agent opened in an earlier session is not a temporary member any more.
- A damaged file (bad JSON, an array instead of an object, entries that are not workspaces, duplicate ids, the reserved `all`) is ignored entry by entry and never breaks the application.

`setProject` (`main.cjs`) writes `workspace.json` through `setLastProject(project)`, that is with the merge: opening a project does not erase the active filter.

Naming: the code already used "workspace" for the application's own state (`workspace.json`, `workspace:list-projects`, `workspace:changed`). The new IPC channels use the plural prefix `workspaces:*` and the new module is `workspaces-store.cjs`; the interface calls them "Workspaces".

## Rules

1. **Visibility.** A project P is visible to the assistant and to the agents working in project A if P shares its knowledge (the existing switch) **and** P is a member of the active workspace, or is granted (a temporary member, and only to the process that opened it). The Home's own search covers the members of the active workspace, including those that do not share (marked "Not shared"), as before but limited by the filter.
2. **Opening a project from outside** (file manager, command line, second launch): the renderer asks where to add the folder if the active workspace does not contain it — the current workspace (the default), another one (the project is added to it and it becomes active), or none (it stays only in All). Cancelling counts as "none": the project opens anyway. A project already in the active workspace opens without asking. The project always enters All, that is, the list, and the opening is done with `join: false` so that the answer decides.
3. **New projects** (created from the assistant, from the interface, or with `open_project create=true`) are added to All and to the active workspace: `setProject` calls `joinActive(project)` when the project was not in the list yet and `join` is not false.
4. **An agent opens a project** (`open_project` without `create`): no dialog. The project enters All as before and appears in the active workspace as a **temporary member**, marked, with "Add to the workspace" and "Ignore"; it is opened with `join: false` and then registered with `addTemporaryProject`. Visibility follows the opener (see below). With All active there is nothing to add.
5. **Sub-projects** are independent: membership of a parent says nothing about its children, and the other way round. The parent still has the files of the child folder (its index includes them): a workspace does not isolate a child from its parent.
6. **Removing.** Inside a workspace the context menu says "Remove from workspace": it takes the project out of that workspace only (`workspaces:remove-project`). In All it says "Remove from the list" (as today) and it also removes the project from every workspace and from the temporary members (`removeEverywhere`). A project that is moved keeps its place in the workspaces (`replacePath`, called by the move flow together with the update of the list and of the sessions).
7. **Missing projects** stay members, are shown as "Folder not found", and do not appear in the graph (`projectGraph` skips entries without a path, `ProjectGraph` also drops `node.missing`).
8. **A project open outside the filter** stays open when the workspace changes: the list and the graph show only the members, and the assistant of that project sees itself and the members that share.
9. **Indexing stays global.** Every project with the index on is kept up to date, whatever the filter, so that changing workspace never meets a stale index. The filter applies when searching and listing, not when indexing: `indexedProjects()` does not look at workspaces at all.

### The single choke point

`limitToMembers(projects, members, extra)` in [shared-knowledge.cjs](../reference/electron/shared-knowledge.cjs.md) is the only place where a workspace becomes a restriction of a project list: `null` members mean no filter, and `extra` are the paths granted to the caller. `visibleProjects` in `workspaces-store.cjs` combines it with `membersFor(workspace)` and, when asked, the temporary members:

- `membersFor()` with nothing, `null` or `''` → the active workspace's members;
- `false` or `"all"` → `null` (no filter), which is how `search_knowledge` asks for every project;
- a name or an id → that workspace's projects, or an error that lists the available ones.

The callers pass `{ granted, workspace }` and nothing else: `outsideFolders` (app) and `outsideSources` (MCP process), `searchProjectsForHome`, `projectGraph`, `listedProjects`.

## Agents and the MCP server

The two workspace tools live in [mcp-server.cjs](../reference/electron/mcp-server.cjs.md), which reads the two files at every call:

- `list_workspaces` (read-only) lists the workspaces with their active flag and their projects, and says which one is active.
- `open_workspace` (a writing tool, so absent in read-only mode) makes one active, or "All". With the app running it goes through the bridge, so the interface updates at once; with the app closed it writes `workspace.json` itself and takes effect at the next start.
- `search_knowledge` takes `workspace`: omitted = the active workspace; `false` (or `"all"`) = every project; a name = that workspace. An unknown name is an error that lists the available ones.
- `project_info` says which workspace is active.
- **Reading is not filtered:** `read_document` / `list_documents` on an explicit `@name` work for any shared project, because the name was seen in a search (possibly with `workspace: false`). The workspace decides what is *offered* and searched by default; it is not a barrier.

### Temporary members and grants

The MCP server is a separate process, one per agent (stdio), that already remembers the project it switched to (`switchedProject`). The opener's visibility is therefore kept in that process, with no need to identify the agent:

- the server keeps `granted`: the projects it opened itself with `open_project` during its life;
- its own tools (`read_document`, `list_documents`, the list of outside sources) include them, and it passes them to the application with the `search_knowledge` call, next to `project`, so the search sees them too;
- the assistant, the Home and the other agents do **not** see a temporary member until the user adds it, which is what keeps the workspace honest;
- `workspace.json › temporary` only drives the interface: the marker, "Add to the workspace" and "Ignore" (`addTemporary`, `adoptTemporary`, `dismissTemporary`).

The bridge ([mcp-bridge.cjs](../reference/electron/mcp-bridge.cjs.md)) accepts `granted` in the context of a local tool call — filtered to strings — and passes it on; `main.cjs` hands it to `search_knowledge` and `open_workspace` in `localTools`.

## What the filter covers


| Surface                                                                                                | Where                                                               | With workspaces                                                                  |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Projects list                                                                                          | `workspace:list-projects` → `listedProjects()`                      | members of the active workspace, temporary members marked                        |
| Home graph                                                                                             | `projects:graph` → `projectGraph()`                                 | members only (plus temporary); the answer carries `workspace` for the layout     |
| Home search                                                                                            | `projects:search` → `searchProjectsForHome(args)`                   | the same over the members; `args.workspace` is the scope chosen beside the field |
| Assistant (`search_knowledge`, `@alias`, `read_document` of other projects)                            | `outsideFolders({ workspace, granted })`, `runKnowledgeSearch`      | the same, with the project list filtered                                         |
| External agents (`search_knowledge` through the bridge or directly, `read_document`, `list_documents`) | `outsideSources()` in `mcp-server.cjs`, `outsideFolders` in the app | the same, filtered, plus the opener's grants                                     |
| Indexing, vectors, graph data                                                                          | `indexedProjects()`                                                 | unchanged                                                                        |


## Code map


| File                                   | What it does                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `electron/workspaces-store.cjs`        | definitions, active filter, temporary members; `visibleProjects`, `membersFor`, `isMember`, `joinActive`; atomic writes with merge; `removeEverywhere`, `replacePath`; the files read on every call                                                                                                                                      |
| `electron/shared-knowledge.cjs`        | `limitToMembers`, beside `sharedProjects` and `outsideFolders`                                                                                                                                                                                                                                                                           |
| `electron/main.cjs`                    | `setProject` merges `workspace.json` and joins the active workspace; the filter in `outsideFolders`, `runKnowledgeSearch`, `searchProjectsForHome`, `projectGraph`, `listedProjects`; the `workspaces:*` IPC channels; `clearTemporary` at startup; `localTools` for `search_knowledge` and `open_workspace`; the removal and move hooks |
| `electron/mcp-server.cjs`              | `list_workspaces`, `open_workspace`, the `workspace` argument of `search_knowledge`, `outsideSources()` reading the files at every call, `granted` passed to the bridge                                                                                                                                                                  |
| `electron/mcp-bridge.cjs`              | `granted` in the context of the local tools                                                                                                                                                                                                                                                                                              |
| `electron/preload.cjs`                 | `listWorkspaces`, `createWorkspace`, `renameWorkspace`, `setWorkspaceMembers`, `addProjectToWorkspace`, `removeProjectFromWorkspace`, `removeWorkspace`, `setActiveWorkspace`, `addTemporaryProject`, `dismissTemporaryProject`, `adoptTemporaryProject`, `listAllProjects`, `onWorkspacesChanged`                                       |
| `src/hooks/useWorkspaces.js`           | the state for the interface, refreshed on `workspaces:changed`                                                                                                                                                                                                                                                                           |
| `src/components/WorkspaceSelector.jsx` | the selector in the projects panel header and, embedded, in front of the Home search field                                                                                                                                                                                                                                               |
| `src/components/WorkspaceDialog.jsx`   | create or edit a workspace: a name, a filter and a switch beside every project; a new workspace becomes the active one                                                                                                                                                                                                                   |
| `src/components/ProjectsPanel.jsx`     | the temporary marker with "Add to the workspace" and "Ignore"; "Remove from workspace" / "Remove from the list"                                                                                                                                                                                                                          |
| `src/components/ProjectsHome.jsx`      | the search scope (all or a workspace), `pruneLayouts` for deleted workspaces                                                                                                                                                                                                                                                             |
| `src/components/ProjectGraph.jsx`      | one arrangement per workspace, falling back to All's when a workspace has none                                                                                                                                                                                                                                                           |
| `src/App.jsx`                          | the external-folder confirmation (`dialogs.radio`), then `addProjectToWorkspace` and `setActiveWorkspace`                                                                                                                                                                                                                                |
| `src/lib/mcpRequests.js`               | `open_project` from an agent: `addTemporaryProject` when the project was only opened, not created                                                                                                                                                                                                                                        |
| `src/lib/graphLayoutStore.js`          | `layoutKeyFor(workspace)` (`openwriter.graphLayout.v1` for All, `…:id` for the others), `clearLayout`, `pruneLayouts`                                                                                                                                                                                                                    |
| `src/i18n/locales/*.json`              | the texts, in the languages of the application (English is the key itself)                                                                                                                                                                                                                                                               |
| `README.md`, `docs/`                   | the "Workspaces" section of the guide; the limit "filter, not isolation"                                                                                                                                                                                                                                                                 |


## Tests

- `tests/workspaces-store.test.cjs`: create, rename, update, remove; All is virtual; the active workspace filters the list and a deleted one does not; the write merges the fields and the filter survives opening a project; a project removed from the list leaves every workspace, a moved one keeps its place; temporary members are in the list but not in the shared knowledge, and a grant counts only for the caller; damaged files; the files are read at every call; `joinActive`; `limitToMembers`.
- `tests/mcp-outside.test.cjs`: the active workspace limits the search and what is offered and is re-read at every call; `workspace` chooses another; `list_workspaces` and `open_workspace`, including the read-only mode and the app closed; the project an agent opened stays visible to that agent and to nobody else.
- `tests/graph-layout-store.test.cjs`: save, read, forget; damaged data; the limit; one arrangement per workspace with All on the old key; `pruneLayouts`.

## Limits and open points

- It is a filter, not a barrier: an agent can still open another folder, and the index is one file for all the projects.
- Switching to a workspace that does not contain the open project leaves the project open, but the interface has **no discreet indicator in the header**: the fact shows only because the project is missing from the list and from the graph.
- The settings do not say that, with the HTTP transport, the grants are shared by the clients that use the same server process.
- All windows share one active workspace: per-window filters are not supported.
- Sub-project children are not isolated from their parents; an option "Exclude sub-projects from the parent's index" could be added later, outside this work.
- The per-workspace arrangement is a storage key and a restart of the graph simulation; with "reduce motion" nothing else changes.

