# electron/dropped-duplicates.cjs

Source: [`electron/dropped-duplicates.cjs`](../../../electron/dropped-duplicates.cjs)

`createDuplicateCheck()` returns, for one drop, a function `(name, buffer)` that says whether a file with that name (ignoring case) and content was already given: [main.cjs](main.cjs.md) saves it once instead of adding a `name (1)` copy.
