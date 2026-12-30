# electron/browser-auth.cjs

Source: [`electron/browser-auth.cjs`](../../../electron/browser-auth.cjs)

The HTTP sign-in (Basic and Digest) of the pages of the internal browser. Proxies and other schemes are left to Chromium.

`createBrowserAuth({ store, ask, dismiss, saveDelay })`:

- `challenge(contents, address, authInfo, callback, { isolated })`: answers with the saved sign-in of that site and realm, once per address; otherwise it asks the user (`ask`), one question for the requests of the same page, site and realm. When nobody can receive the question, the sign-in is cancelled.
- `respond(requestId, { username, password, save } | null, owns)`: the answer of the interface, accepted only for a page of that window.
- `settled(contents)` / `closed(contents)`: a password to be saved is written only once the site has accepted it (the page finished loading, or `saveDelay` went by); a new challenge means it was wrong and drops it.

Saving follows [browser-passwords.cjs](browser-passwords.cjs.md) (`https`, or `http` on the computer itself). Isolated agent tabs neither use nor save passwords. The saved password never reaches the interface. The dialog is [BrowserAuthDialog.jsx](../src/components/pages/BrowserAuthDialog.jsx.md). Tested in `tests/browser-auth.test.cjs`.
