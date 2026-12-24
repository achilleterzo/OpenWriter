# electron/sessions-store.cjs

Source: [`electron/sessions-store.cjs`](../../../electron/sessions-store.cjs)

The file of the sessions (`sessions.json`: open tabs and drafts, one session per key). The rule: content that could not be read is never overwritten.

`createSessionsStore({ file, onProblem })` returns:

- `load(key)`: the session, or `null`.
- `save(key, session)`: writes it atomically ([atomic-write.cjs](atomic-write.cjs.md)); raises when the file cannot be read.
- `update(change)`: rewrites all the sessions (a moved project); does nothing when the file cannot be read.
- `pendingCopy()` returns the path recorded in `sessions.json.notice` only for an existing regular file with a recovery name in the sessions directory. `dismiss(copy)` clears the notice only if it still identifies the displayed copy.

A missing file indicates an empty session store. Invalid UTF-8, malformed JSON or a session with an invalid tab or collection structure triggers recovery. The store moves the original file to `sessions.damaged-<timestamp>.json` in the same directory, falls back to copying it if necessary and starts with empty sessions. The store preserves earlier copies. If reading or preserving the file fails, the original remains intact. If a session failed to load and the file becomes readable again, the store copies the file before replacing that session.

`onProblem` receives `{ kind: 'damaged' | 'replaced', copy }` or, once, `{ kind: 'unreadable', file }`; [sessions-warning.cjs](sessions-warning.cjs.md), wired by [main.cjs](main.cjs.md), shows it as a warning with a button that reveals the file.
