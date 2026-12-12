# dialog-folders.cjs

Source: [`electron/dialog-folders.cjs`](../../../electron/dialog-folders.cjs)

The last folder used in the "Browse", "Open" and "Save as" dialogs, **one per open project and per kind of choice** (documents, images, chat attachments, other), so that the folder where you take images from is not lost by opening a document, and a dialog starts where the previous one ended in that project. A project with nothing remembered, and a window without a project, start from the usual place.

- `createDialogFolders({ file })`: the store lives in `dialog-folders.json` in the application data folder, not in the project (it is a convenience of this computer).
- `folderFor(project, fallback, kind)`: the remembered folder if it still exists, otherwise `fallback`.
- `remember(project, picked, kind)`: remembers the folder of what was chosen: for a file its folder, for a folder its parent (so the dialog shows the folder just chosen among the others). Relative paths are ignored.

Used by `openDialog` and `saveDialog` in [main.cjs](main.cjs.md): File → Open, the icon, the images, the attachments of the chat, the skill and project-setup imports, the Markdown with embedded images, the reference folders, the project folder, and Save as for new files. A folder asked for on purpose (the folder of a document) wins over the remembered one; the dialogs that create or move a project keep their own starting place.
