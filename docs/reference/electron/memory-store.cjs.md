---

# electron/memory-store.cjs

Source: [`electron/memory-store.cjs`](../../../electron/memory-store.cjs)

Project memory persistence in `.ow/memory.json`.

## Data model

Stores an array of entries with these fields:

- `id`: UUID.
- `title`: optional title, limited to 120 characters.
- `text`: required memory text, limited to 4,000 characters.
- `files`: paths associated with the entry, limited to 20.
- `author`: `ai` or `user`; defaults to `user`.
- `createdAt` and `updatedAt`: ISO timestamps.
- `status: 'proposed'`: suggested and waiting for the user; `replaces` names the entry it would supersede when accepted. `status: 'rejected'`: discarded, kept (the latest 100) only so that it is not proposed again. Neither is part of the memory. `source`: where a proposal comes from (`conversation:item`).
- `propose(entry)` → `{ entry }` or `{ duplicate }` (same source or same text, whatever its status); at most 30 waiting.
- `status: 'superseded'`, `supersededAt`, `supersededBy`: only on an entry that is no longer valid. It is kept as history, but it is not sent to the assistant, and `recall` and `list_memory` leave it out unless asked.

Paths use forward slashes, cannot leave the project or reference `.ow`, and duplicate paths are removed. On disk they are relative to the `.ow` that owns the entry (the nearest one to its files, see [project-owner.cjs](project-owner.cjs.md)), while the store presents them relative to the open project and adds an `origin` field: the owner project path relative to the open one, `''` for the project itself.

## Operations

- `list()`: every entry of the open project and of its sub-projects.
- `add({ title, text, files, author, supersedes })` (`supersedes` marks that entry as replaced by the new one): adds an entry to the `.ow` nearest to its files (the open project when it has none, or when they belong to different projects); at most 300 current entries (`MAX_ENTRIES`) per store.
- `update(id, changes)`: updates the title, text, associated files or status (`superseded` / `current`); when the new files belong to another project, the entry moves to that project's memory.
- `remove(id)`: removes an entry and returns whether it existed.
- `relocate(from, to)`: after a file or folder has been moved or renamed (absolute paths, already on disk in the new place), updates the references of the entries concerned; an entry that followed an element which changed project moves, or is duplicated, in the memory of the new project.

The store creates `.ow` when writing and treats a missing `memory.json` as an empty memory. Invalid JSON raises an error instead of discarding the entries.