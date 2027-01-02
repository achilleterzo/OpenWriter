# Projects and data

What a project is on disk, the file explorer, sub-projects, linked documents, the main project, conversations and history.

[Back to the technical documentation](../README.md) · [Back to the README](../../README.md)

A project is a working directory. When it is opened, OpenWriter creates or reuses a `.ow` directory containing project settings, assistant context, skills, conversations, attachments, notes, memory, and document history. These files are plain text or JSON. A `.ow/.gitignore` created by OpenWriter keeps personal data (conversations, history, notes, browser history and the like) out of Git; edit it to change what is shared.

If you prefer to leave nothing in the folder, turn on **Keep the project data outside the folder** in the advanced project settings. The data moves to the OpenWriter data directory: move or rename the project from OpenWriter, otherwise the link to its data is lost.

The Project menu of the application holds what the file explorer header offers (new document, new folder, reference folder, moving a project here, refresh, showing the folder in the file manager) and the project settings. The settings of a project open in a window like the general settings, with the same tabs where they apply — General (name, icon, context, languages, spell checker), Appearance (editor font and accent color, previewed at once for the open project and kept only when saved), AI (model, reply language, temperature, tools, approval), Quick actions, Skills and Advanced (versions, search index, setup sharing, context copy); what concerns the whole application (associations, local models, agents, updates) stays in the general settings.

In the file explorer, clicking the free area below the rows clears the selection, and right-clicking it opens the project menu (new folder, new document, new text file, paste, reference folder, moving a project here, refresh, project settings, showing the folder in the file manager) for the project root. A folder's own menu has "New text file…" too. A new text file gets the `.txt` extension unless you type another one, and opens in the text reader, where only you edit it: the assistant can read it like any other readable file, as before. The reference folders are listed in a panel fixed at the bottom of the explorer, always in view: it is as tall as they need, up to five rows, then it scrolls. Drag its top edge to change that maximum, from one row to half the explorer (double-click to reset); the choice is remembered.

The projects view lists the known projects with an avatar (the project's icon, or one generated from its name), and a context menu to open, configure, move, reveal, or remove them. A project can have a name of its own in its settings (the field starts with the folder name; the `@` in front is only decoration): the name is used in the lists, the graph, the explorer, and by agents, and the `@alias` of a project in the searches of other projects comes from it.

### File explorer

- **Workspace.** The selector at the top of the Files panel (which has no title) switches the active workspace, creates one and edits it.
- **Header.** The project name is a drop-down to switch to another project of the active workspace; the button beside it opens the project folder in the file manager.
- Move through the tree with the arrow keys, Home, and End; Enter opens a file, F2 renames, Del deletes. Dropping on a folder moves, from outside the project it copies.
- **Selection.** Ctrl/Cmd+click adds or removes a row, Shift+click (or Shift+arrows) selects a range, Ctrl/Cmd+A selects everything visible. Dragging, the context menu, copy, cut, and delete all act on the whole selection, with a single confirmation.
- **Any file.** Dragging, dropping and pasting accept every kind of file, not only the supported formats: the assistant can read what the app cannot open and turn it into a Markdown document.
- **Images from a web page or another app.** An image dragged into a folder from the built-in browser, a web page or an app that hands it over as data (not as a file on disk) is saved in that folder, named after the image (or `image.png`) and numbered if the name is taken.
- **Folders** work like files: they can be dragged inside the tree, dropped from the file manager (copied with their content), copied, cut, and pasted.
- **System clipboard.** Copy or cut in OpenWriter and paste in the file manager or another program, and the other way round. Dragging also hands files and folders to the system.
- **DOCX and PDF.** Opening one from the file list shows it as it is, read-only, and creates no file. The bar above it offers **Convert to Markdown** (it creates the `.md` with the same name next to it and switches to it; if one exists already, that one is opened and never overwritten) and, for a PDF, **View the PDF** (the PDF viewer in a browser tab). The assistant, when it needs to edit one, converts it by itself. A converted document keeps its original under it; deleting the document moves the original to the trash with it, and renaming or moving the document carries the original along.
- Changes made by other programs (a file pasted, created, moved, or deleted) appear in the tree by themselves.
- Deleting a file from OpenWriter closes its tab, unsaved changes included.
- Confirmations (delete, move) use the application's own dialogs, not the system's.

### Marked folders

The first row of the tree is the project root: its menu creates and pastes there, adds reference folders and marks the whole project. The context menu of a folder, the root included, has **Mark folder**, with marks that can be combined. A marked folder is filled with the colour of its kind (blue documentation, amber decision records, violet design, green source code, pink sources, orange manuscript, fuchsia reference sheets, grey if only excluded), beside the small icon of each mark; with several marks the first in this list gives the colour:

The assistant and the external agents are told about the marked folders and how to treat them.

- **Documentation**, **Decision Record**, **Design**: what the project says about itself. The design is read before proposing changes.
- **Source code**: the code is not indexed for the search by relevance: it is searched as text. The documents in these folders are indexed like any other, so the type can be chosen in the search of the Projects Home, which finds those documents, not the code.
- **Sources**: material written by others (articles, excerpts, research). The assistant is asked to cite it, not to rewrite it or take it as your voice. Only Markdown and text files are searched: a PDF or DOCX is found once it has its Markdown version.
- **Manuscript**: the work itself, the reference for style and for what has already been said.
- **Reference sheets**: characters, places, glossary, timeline: what consistency is checked against.
- **Excluded from search**: the folder and everything in it is left out of the searches of the assistant and of the agents. The search of the Projects Home, which is yours and global, still finds it, and it stays visible in the tree, dimmed. It is a filter, not a lock: a file can still be opened and read, and a search that names the folder looks in it.

All but the exclusion are also search labels: the assistant and the agents can search only the folders marked so (for example only the decision records). Ask for it in your own words.

In a Decision Record folder, a record (for example an ADR) whose header says `Status: Superseded by …` or `Deprecated` is flagged as not current in the searches of the assistant and of the agents, and listed after the others.

The assistant and the external agents can set and remove marks too, when you ask them (`mark_folder`), the exclusion included. They are not available to an agent connected in read-only mode, and in the assistant they follow the switch "Creating files and folders".

The marks are saved in `.ow/folders.json` and follow a folder renamed or moved inside OpenWriter.

### Sharing a project's setup

The context, instruction files, skills, and settings of a project (not the history, conversations, or notes) can be exported to a single file and applied to another project, as a standard way of working on shared projects.

### Project icon

In the project settings, click the avatar to choose an image: PNG, JPG, GIF, WebP, BMP, ICO, AVIF, or SVG. Raster images are resized and stored as `.ow/icon.png`; SVG, and animated GIF or WebP images up to 1 MB, are kept as they are. The icon travels with the project.

### Sub-projects

A folder that contains its own `.ow` directory is a sub-project (created on request from the file explorer's context menu, and shown with its own icon). As with Git, the nearest `.ow` owns a document's history and notes, so they stay with the sub-project whether you work on it from the parent project or open it as a project of its own. Dragging a document into or out of a sub-project in the file explorer moves its history, notes and memory entries along with it. The assistant receives the instructions of every project enclosing the active document (the nearest one prevailing), unless the sub-project turns inheritance off.

A sub-project can be made standalone by moving it out of the project, and a standalone project can be moved in as a sub-project, from the file explorer's context menu. The whole folder moves, with its `.ow`.

### Moving a project

From the projects view (context menu) or the project settings, a project can be moved to another folder. The project list and the saved sessions follow it, and the open project stays open in its new place.

### Linked documents

A project can link Markdown files that live elsewhere, without copying them. Linked documents appear in their own section of the explorer, open and save at their original location, and can be unlinked or pointed to a different file if the original was moved. When the assistant creates a project from a conversation, the documents involved are linked, not copied.

### The main project

When no project is open, OpenWriter uses a built-in main project, stored in a `main` folder with its own `.ow` inside the application data directory. It holds the conversations, notes, memory, instructions, and skills of that mode, and it always keeps the history and notes of documents opened from outside the current project. In this mode the assistant works on the documents open in tabs, identified by their full paths.

### Conversations and history

Conversations are stored as readable JSON files and support renaming, deletion, branching, copied message history, and additional conversation context. Image and PDF attachments are stored separately and referenced from the conversation log.

Document history supports automatic and manually labelled versions, comparison with the current document, restore, and deletion. Up to 100 versions are retained per document, with older automatic versions removed first.
