# electron/sessions-store.cjs

Source: [`electron/sessions-store.cjs`](../../../electron/sessions-store.cjs)

The file of the sessions (`sessions.json`: open tabs and drafts, one session per key). The rule: content that could not be read is never overwritten.

`createSessionsStore({ file, onProblem })` returns:

- `load(key)`: the session, or `null`.
- `save(key, session)`: writes it atomically ([atomic-write.cjs](atomic-write.cjs.md)); raises when the file cannot be read.
- `update(change)`: rewrites all the sessions (a moved project); does nothing when the file cannot be read.
- `pendingCopy()` / `dismiss()`: the set aside copy the user has not been told about yet, kept in `sessions.json.notice`.

A missing file means no sessions. A damaged one (not JSON, or not an object) is renamed to `sessions.damaged-<date>.json` next to it (copied if it cannot be renamed) and the sessions start empty; earlier copies are never overwritten. When the file cannot be read, or set aside, it stays as it is. If a session could not be loaded and the file is readable again at the first save, the file is copied aside before that session is replaced.

`onProblem` receives `{ kind: 'damaged' | 'replaced', copy }` or, once, `{ kind: 'unreadable', file }`; [sessions-warning.cjs](sessions-warning.cjs.md), wired by [main.cjs](main.cjs.md), shows it as a warning with a button that reveals the file.
