# electron/sessions-warning.cjs

Source: [`electron/sessions-warning.cjs`](../../../electron/sessions-warning.cjs)

Builds the native warning shown when the sessions file containing open tabs and drafts is damaged, replaced, or unreadable. The warning identifies the preserved file and lets the person reveal it in the file manager or close the dialog.

`createSessionsWarning({ dialog, shell, t, dismiss, pendingCopy, log, whenReady, currentWindow })` returns:

- `warn({ kind, file, copy })`: logs the problem, waits for Electron to be ready, and shows the warning. `kind` is `damaged`, `replaced`, or `unreadable`; `copy` is the preserved file when one exists.
- `warnPendingCopy()`: shows the warning for a copy recorded by the sessions store at an earlier startup.

The crash log records only the problem category. The dialog displays the path and calls `dismiss(copy)` after it closes so that a newer notice remains available.
