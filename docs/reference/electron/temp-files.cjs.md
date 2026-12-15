# electron/temp-files.cjs

Source: [`electron/temp-files.cjs`](../../../electron/temp-files.cjs)

The naming convention for the temporary files of the assistant: a name that starts with `temp~` (for example `temp~draft.md`).

The assistant gives that name to the scratch files it creates only for its own work (a test export, a working draft). `delete_file` removes a file marked this way without asking the user for confirmation (`tools:delete-path` in [main.cjs](main.cjs.md)); the file still goes to the trash, so it can be recovered. Anything else, and every folder (even one called `temp~…`), keeps the confirmation dialog.

- `TEMP_PREFIX`: `'temp~'`.
- `isTempName(name)`: `true` when the name starts with the prefix and has something after it (case-sensitive).
- `isTempFile(filePath)`: the same check on the file name of a path; a `temp~` folder in the path does not count.
- A `temp~` Markdown document that has a converted original (DOCX/PDF) is not exempt: it asks like any other.
