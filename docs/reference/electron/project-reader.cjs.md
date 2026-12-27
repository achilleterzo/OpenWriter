# electron/project-reader.cjs

Source: [`electron/project-reader.cjs`](../../../electron/project-reader.cjs)

Reads the projects' disks for the [project cache](project-cache.cjs.md) outside the main thread, so a sleeping or slow disk does not block the application. There is one worker thread per volume (drive letter or network share), started when first needed: a slow one does not make the others wait. The reads are synchronous on purpose: they occupy only their own thread, while asynchronous ones would use the few libuv threads shared by the whole process.

`createProjectReader()` returns `run(op, directory, data)`, with `op`:

- `read`: name, search options, saved web pages and icon (`{ kind, buffer }`), or `{ missing: true }`;
- `owners`: the sub-projects, or `null` when the folder is missing;
- `look`: what a search needs, read at that moment: search options, saved web pages and folder marks;
- `references`: the reference folders of a project that is not open;
- `outdated`: which of the given passages belong to superseded or deprecated decisions.

A thread with no pending request does not keep the process alive; one that stops is replaced at the next request.
