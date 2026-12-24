# electron/folder-marks.cjs

Source: [`electron/folder-marks.cjs`](../../../electron/folder-marks.cjs)

Marks the user puts on the folders of a project, stored in `.ow/folders.json` as `[{ path, marks }]`, at most 200 folders per store:

- `documentation`, `adr` (shown as Decision Record), `design`, `source` (code), `bibliography` (shown as Sources), `manuscript`, `sheets` (Reference sheets): an important reference folder of that kind. The assistant and the agents are told which folders are marked and, for the marks that change how to work, how to treat what they hold. These are instructions, not permissions: nothing stops an edit.
- `excluded`: the folder and its subfolders are left out of `search_files` and `search_knowledge`, for the assistant and for the agents. The documents stay in the index, so that the search of the Home (the global one) still finds them. It is a filter, not a barrier: a search whose `path` points into the folder looks there, and the files can be read.

All the marks but `excluded` are also **labels** of the searches: `search_knowledge` and `search_files` take `label` and look only in the folders marked so. `search_knowledge` does it in the project and in the shared ones that have such folders; `search_files` in the project, and with `source` and no `glob` it searches every text file, because code is not among the documents searched by default. The exclusions still apply. The search of the Home has a list of types next to the one of the workspaces, with the labels found where it searches and how many folders carry each; `source` is not offered there, because the Home searches documents and not code.

The user sets the marks from the tree; the assistant (tool group "Creating files and folders") and the agents (MCP, not in read-only mode) set them with `mark_folder`, `excluded` included. `markFolder(store, { path, marks, remove })` is that tool: names are checked before anything changes, only existing folders of the project can be marked, and a removal also works for a folder that is gone. The app watches `.ow/folders.json`, so a change made by an agent shows in the tree at once.

The project root can be marked too (path `''`): the mark covers the whole project, so `excluded` on the root leaves the project out of the searches of the assistant and of the agents, its own and those of the other projects. The root of a sub-project is stored in its own `.ow`, so the mark holds whether it is opened alone or from the enclosing project.

A folder belongs to the `.ow` nearest above it ([project-owner.cjs](project-owner.cjs.md)), so a folder of a sub-project is stored in the sub-project, and paths on disk are relative to that `.ow`.

- `createFolderMarksStore({ getProjectPath })`: `list()` (`[{ path, marks, missing }]`, sub-projects included), `set(folder, mark, on)`, `relocate(from, to)` (the marks follow a folder renamed or moved inside OpenWriter; a change made outside leaves them on the old path, flagged `missing`).
- `excludedFolders(directory)`: the excluded folders of a project; a damaged file counts as none, so that a search does not fail.
- `searchLabel(value)`: the label asked by a search, checked; `labelledFolders(directory, label)`: the folders that carry it, without the ones inside another.
- `activeExclusions(excluded, folder)`: the ones that apply to a search restricted to `folder`.
- `describeMarks(entries)`: the text the assistant reads.

The list of sub-projects is kept for a few seconds: one search of many projects asks for it many times.
