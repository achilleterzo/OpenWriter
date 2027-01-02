# Technical Documentation

OpenWriter is a desktop Markdown editor with an integrated AI writing assistant.

Documented source files have reference pages under [`docs/reference/`](reference/). The Project Structure section lists the documentation pages in their real directory hierarchy and links each page to the physical source file it documents.

## Feature guides

What each area does, written for the user and moved out of the root [README](../README.md) to keep it short: [Documents and the editor](guide/documents-and-editor.md), [The assistant](guide/assistant.md), [External agents (MCP)](guide/external-agents.md), [Projects and data](guide/projects.md), [Projects Home](guide/projects-home.md), [Workspaces](guide/workspaces.md), [Knowledge: search, sharing, saved pages](guide/knowledge.md), [The application and the system](guide/system.md), [Privacy](guide/privacy.md).

## Design notes

Designs agreed before they are built: [Workspaces](design/workspaces.md) (a filter that limits the project list, the Home and the knowledge reachable by the assistant and the agents); [Core and windows](design/core-and-windows.md) (proposal: one process with the services as a core and the windows as views, shared chat runs, changes visible between windows).

## Architecture decisions

The principles the project is built on and the decisions that constrain later work, one short record each: [Architecture decision records](adr/README.md).

## Technology Stack

The project is built with Electron, React, Vite, Tailwind CSS, and Tiptap.

## Editor Features

- Rich-text editing with Markdown as the native format: H1–H7 headings, bold, italic, strikethrough, inline code, links, bullet, numbered and task lists, blockquotes, code blocks, tables, horizontal rules, and undo/redo.
- Text alignment (left, centre, right, justified) saved as GitHub-compatible `<div align>` blocks; a paragraph that holds nothing but a linked image (a badge) no longer leaves an empty line in the file ([textAlignExtension.js](reference/src/lib/textAlignExtension.js.md)).
- Extended Markdown kept exactly as written: GitHub alerts (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`), footnotes (`[^1]`), LaTeX formulas (`$…$`, `$$…$$`), front matter, block and inline HTML ([rawMarkdownExtensions.js](reference/src/lib/rawMarkdownExtensions.js.md), [footnoteExtensions.js](reference/src/lib/footnoteExtensions.js.md), [mathExtensions.js](reference/src/lib/mathExtensions.js.md)).
- Typographic rules while typing: `--` becomes «–», `–-` becomes «—», `...` becomes «…», never at the start of a line and never inside code ([smartDashesExtension.js](reference/src/lib/smartDashesExtension.js.md)).
- Safe serialisation of the marks: spaces at the edges of bold or italic text no longer break the delimiters and leave literal asterisks in the file ([markExtensions.js](reference/src/lib/markExtensions.js.md)).
- A floating bar on the selection for the marks, links (Ctrl+K, also on images) and image details: alt text, title, link, replace, remove ([SelectionToolbar.jsx](reference/src/components/pages/SelectionToolbar.jsx.md)).
- Marks along the side of the document show the assistant edits still to review and the open notes ([ChangeMarkers.jsx](reference/src/components/pages/ChangeMarkers.jsx.md)).
- An AI-likelihood check of the current text, with a score, a confidence and a rationale shown next to the toolbar button.
- Opens `.md`, `.markdown`, `.mdown`, `.docx`, `.pdf`, and project images.
- Markdown files are saved to their original path; DOCX and PDF files are imported as new documents and saved as Markdown. In a PDF the images stay where they were on the page ([pdf-import.cjs](reference/electron/pdf-import.cjs.md)).
- Exports to DOCX and PDF, and a self-contained Markdown export with the images embedded as `data:` URIs ([markdown-embed.cjs](reference/electron/markdown-embed.cjs.md)).
- Find and replace with live highlighting, a match counter, match-case, whole-word and regular-expression options, and `$1` capture groups in replacements.
- Replace all is handled as a single undoable operation.
- Images of a document (in its `images/` folder) follow it when it is moved, and a shared image is copied instead ([document-images.cjs](reference/electron/document-images.cjs.md)). The images a document uses are found through the Markdown tokens, so the examples inside a code block are left alone ([markdown-images.cjs](reference/electron/markdown-images.cjs.md), [markdown-tokens.cjs](reference/electron/markdown-tokens.cjs.md)).
- Links and images are written with the right syntax: a destination with spaces or brackets goes between `<…>` with the escapes it needs, and a text or a title with `[`, `]` or `"` cannot break the line ([markdownSyntax.js](reference/src/lib/markdownSyntax.js.md)).
- Editor fonts: a bundled set of Google Fonts plus the ones installed from the catalog, kept in the application data so they also work offline ([fonts.js](reference/src/lib/fonts.js.md), [fonts.cjs](reference/electron/fonts.cjs.md)).
- Files can be copied or cut in OpenWriter and pasted in the system file manager, and the other way round ([file-clipboard.cjs](reference/electron/file-clipboard.cjs.md)).

## Projects and Tabs

A project corresponds to a working directory. The file explorer displays folders and documents, while AI CLIs run from the project directory.

Tabs support multiple documents at the same time, with independent undo history, scroll position, and unsaved-change indicators.

Side panels are resizable and their dimensions are remembered. The rail on the left switches between the projects list, the file explorer, the heading outline, the notes, the bookmarks, the history, the document info (statistics), and the project memory ([ActivityBar.jsx](reference/src/components/pages/ActivityBar.jsx.md)).

A tab opened by a single click is a preview and is replaced by the next file, until the user works on it or double-clicks to keep it. Many modified documents can be saved at once from the tab bar.

The context menu can open, rename, move to the trash, and reveal files and folders in the file manager. Drag and drop copies documents into the project without overwriting existing files.

The session is restored per project, including open tabs, unsaved drafts, the active document, expanded folders, and panel state. If the sessions file is damaged it is set aside as `sessions.damaged-<date>.json` in the user data directory, keeping the text of the drafts, and you are told where it is.

A folder with its own `.ow` directory is a sub-project: the nearest `.ow` owns the history, the notes and the bookmarks of a document ([project-owner.cjs](reference/electron/project-owner.cjs.md)). A project can also link Markdown files that live elsewhere, without copying them ([project-links.cjs](reference/electron/project-links.cjs.md)), point at reference folders outside it that the assistant may only read ([project-references.cjs](reference/electron/project-references.cjs.md)), and choose an icon that travels with the project ([project-icon.cjs](reference/electron/project-icon.cjs.md)).

Bookmarks are named anchors in a document: they can be linked as `file.md#name`, and a flagged one is a point the user wants the assistant to look at ([bookmarks-store.cjs](reference/electron/bookmarks-store.cjs.md)). The setup of a project — context, instruction files, skills and settings — can be exported to a single file and applied to another project ([project-pack.cjs](reference/electron/project-pack.cjs.md)).

## Project Settings and History

When a folder is opened, an `.ow` directory is created or reused at the project root:

```text
.ow/
  project.json
  context.md
  skills/
  memory.json
  folders.json
  chat/
    attachments/
  image-descriptions/
  notes/
  bookmarks/
  links.json
  references.json
  icon.png
  browser-history.json
  browser-history-agent.json
  history/
    chapters/intro.md/
      index.json
      <id>.md
```

The directory contains settings, the assistant context, the linked documents and reference folders, the project icon, project memory, conversations, attachments, the descriptions the assistant saved of the project images, notes, bookmarks, the browser history, and document versions. Its contents are plain text or JSON, and every write is atomic ([atomic-write.cjs](reference/electron/atomic-write.cjs.md)).

OpenWriter creates `.ow/.gitignore` when it is missing, so that conversations, document history, notes, bookmarks, browser history, saved web pages, image descriptions, linked documents and reference folders are not committed by mistake. Settings, assistant context, skills, memory, folder marks, MCP servers and the icon stay versionable. An existing `.gitignore` is never overwritten, and files already tracked by Git stay tracked.

To leave nothing in the project, turn on **Project settings → Advanced → Keep the project data outside the folder**: the contents of `.ow` move to `project-data/` in the application data directory, listed in `external-projects.json` ([ow-location.cjs](../electron/ow-location.cjs)). The data then does not travel with the folder: it follows moves and renames made from OpenWriter, not those made outside it.

A version is saved when the text changes. Manually labeled versions can also be created. Up to 100 versions are retained per document, with older automatic versions removed first.

History can compare a version with the current text, restore it, or delete it. Before a restore, the current text is archived so the operation remains reversible.

## AI Assistant

The assistant is available in a side panel and can work on the current selection or the entire document. A selected passage can also be discussed on its own: the buttons of the selection bar, or the right-click menu, attach it to a new or the current conversation, and from then on the model receives the passage instead of the whole document.

Quick actions (proofread, rewrite, summarize, lengthen, review) can be edited in Settings, and you can add your own; a project can also have actions of its own, shown in the chat before the general ones. By default Review leaves its remarks as notes in the document. Conversations are saved in the project and can be renamed, deleted, or branched.

Responses are streamed and may include the model's reasoning or progress state. Token usage is shown per reply and per conversation. The tool-chain limit is configurable in Settings, together with the option to continue on its own when the limit is reached.

### Writing Skills

A writing skill is a reusable pack of style, tone of voice, rules, reference examples and quick actions, stored as a Markdown file. The global library lives in the user data directory (Settings → Skills); a project can have its own skills in `.ow/skills/`, which take precedence over global ones with the same id. The project settings choose the skills active by default, and each conversation can add or remove skills from the chat. Skills can be generated by the AI from a sample text or from the current conversation and reviewed before saving.

### Tools

- Reading project file listings and document contents; the `.ow`, `.git`, and `node_modules` directories are never exposed. `list_directory` is recursive by default, so one call returns the whole hierarchy below a folder.
- Reading the current editor content for open files, including unsaved changes.
- Searching the project files for a word, a phrase or a regular expression — the results as a list of files, as matching lines with context, or as totals only — with the same search as the MCP server ([project-search.cjs](reference/electron/project-search.cjs.md)); unsaved editor text takes the place of the file on disk.
- Delegating an exploration to a research assistant: a second model, chosen in Settings → AI, that searches and reads the project on its own and returns a short report with paths and line numbers, so that the readings stay out of the conversation ([researchAgent.js](reference/src/lib/researchAgent.js.md)).
- Creating directories and new Markdown or text files without overwriting existing files.
- Moving and deleting project files through the app's controlled project operations.
- Creating notes anchored to text and suggestions with accept/rejectable replacements.
- Setting bookmarks: named anchors in a document, linkable as `file.md#name`, with a flag and a note to point a passage out.
- Inserting and replacing text in the open document through the editor, with undo support through `Ctrl+Z`.
- Optional web browsing through DuckDuckGo and reading open browser tabs.
- Taking document or browser screenshots and reading images for vision-capable models. `describe_image` saves a description of a project image in `.ow/image-descriptions/`, and `view_image` returns that description instead of the image from then on (`again` shows the image itself), so the same image is never looked at twice.
- Asking single-choice or multiple-choice questions and sequential questionnaires.

### Supported Providers

CLI providers run without API keys from the environment; authentication is handled through OAuth. OpenWriter instructs them not to run shell commands or modify files outside the app's controlled project operations.

Ollama, Ollama Cloud, OpenRouter, Codex, Claude, and Gemini are supported. Ollama Cloud, OpenRouter, and Gemini use an API key kept in the operating system's encrypted credential storage; the CLI providers authenticate through OAuth.

### External Agents (MCP)

OpenWriter also exposes its project to external agents as an MCP server ([mcp-server.cjs](reference/electron/mcp-server.cjs.md), configured from Settings → Agents (MCP), [McpSettings.jsx](reference/src/components/pages/McpSettings.jsx.md)). It normally speaks on stdio, started by the agent's client; for the clients that cannot start a program it can also be turned on over HTTP (Settings → Agents (MCP) → HTTP server): the same server, listening only on `127.0.0.1` at a fixed address with a token kept in the application data and regenerable, and working while OpenWriter runs ([mcp-http.cjs](reference/electron/mcp-http.cjs.md)).

- **What an agent reaches**: the documents of the project, the documents linked to the project, and the documents open in OpenWriter (also outside the project folder: opening one in the editor makes it part of the active workspace). Any other path on the disk is refused. Folder listing and search concern the project folder only.
- **What it reads**: the context, the instructions, the skills, the notes, the bookmarks, the memory, and the documents (the saved file, or with `read_open_document` what the user sees right now, unsaved changes included). The whole file tree comes in one call: `list_documents` is recursive by default and `read_project` is its alias. Its text search is `search_files` (`search_documents` is the old name, still accepted): the same search as the assistant's ([project-search.cjs](reference/electron/project-search.cjs.md)), which with the application running also searches the unsaved text of the documents open in the editor instead of the older files on disk. It can also read the chats of the assistant (`list_chats`, `read_chat`), to follow what `ask_agent` set in motion and check its result.
- **What it writes**: notes, suggested changes (a note with a replacement) and bookmarks, which are stored in `.ow` and reviewed in the Notes panel; new documents and folders (`create_file`, `create_folder`: inside the project, never overwriting); and, with the application running, edits to the documents open in the editor — `replace_text`, `insert_text` and `replace_document`. Those edits are applied to the live editor through a local bridge ([mcp-bridge.cjs](reference/electron/mcp-bridge.cjs.md), [mcpRequests.js](reference/src/lib/mcpRequests.js.md)): they are marked for the user to accept or reject, can be undone with Ctrl+Z, and nothing is written to the file until the user saves. A document that is not open is opened in a tab first.
- **What it opens, in the application**: `open_document` brings a document of the project, or any document file outside it, in front in a tab (opening it is what makes it part of the active workspace); `open_project` opens a project folder and switches the application to it, with `create=true` to create a new project there first (with OpenWriter closed the folder is created but nothing switches, so the server keeps the project it had); `ask_agent` hands a task to the built-in writing assistant, which works on it in the app in parallel with the agent — the request is signed with the agent's name and the answer says in which chat and at which message it landed, so the agent can follow it with `list_chats` / `read_chat`.
- **Switches**: `--read-only` (Settings → Agents (MCP) → Read-only) removes every writing tool, the bridge ones included; "Let agents change the documents open in OpenWriter" turns the editor edits off at any time, without regenerating the client configuration; the HTTP server has its own switch and its own read-only option, and its token can be renewed.

## Spell Checking

The editor and chat input underline spelling errors and offer suggestions in the context menu. Words can be added to the dictionary, and languages can be selected in General Settings with project-level overrides.

## Appearance

System, light, and dark themes are available, together with six accent colors (ash, violet, cyan, emerald, rose, amber) and settings for font, size, line spacing, and text width, with a live preview. The editor font is a system typeface or one of the Google Fonts bundled with the application or installed from the catalog ([FontPicker.jsx](reference/src/components/pages/FontPicker.jsx.md)); a project can override it. Preferences are stored in the application data, so they no longer depend on the page address or the installation folder ([preferences.js](reference/src/lib/preferences.js.md)).

## Local Development

Requirements: the current or a later Node.js LTS version and npm.

```bash
npm install
npm run dev
```

`npm run dev` starts the Vite server and opens the Electron window. Changes in `src/` reload automatically; changes in `electron/` require restarting the command.

For a production build:

```bash
npm run build
npm start
```

### Checks

- `npm run lint` runs ESLint on `electron/`, `src/` and `tests/` ([eslint.config.js](../eslint.config.js)): syntax errors, names that do not exist or are never used, the rules of React hooks. It allows no warnings. A hook dependency that is left out on purpose carries an `eslint-disable-next-line react-hooks/exhaustive-deps -- <reason>` comment. `no-control-regex` is off on purpose (the cleaning regexes strip control characters), and empty `catch {}` blocks are allowed.
- `npm run lint` also runs the type check (`npm run typecheck`, `tsc -p tsconfig.json`) on the files listed in `include` of [tsconfig.json](../tsconfig.json): plain JavaScript with JSDoc types and `// @ts-check` at the top, in strict mode, no compilation. Today these are the pure modules `src/lib/merge3.js`, `src/lib/externalChanges.js`, `electron/document-write.cjs` and `electron/atomic-write.cjs`. To bring another file under the check, annotate it (parameters, return value, `@template` for generic helpers), add `// @ts-check` and list it in `include`.
- `tests/ipc-contract.test.cjs` (part of the unit tests) keeps the three sides of the IPC in line by reading the code: every `ipcRenderer.invoke` in the preload has an `ipcMain.handle`, every handler is called by the preload (the only exception, `embed:reply`, is listed in the test), every `send` has an `ipcMain.on`, every event the preload listens to is sent by the main process, and every `electronAPI.x` (and `electronAPI.group.y`) used in `src/` exists in the preload. Channels built at run time are not read. When you add a channel, add it to the preload and to the main process in the same change.
- `npm run test:unit` runs the unit tests (`node --test`); `npm test` also builds the renderer.

## Project Structure

Documentation pages under `docs/reference/`, in their real directory hierarchy. Each entry links to its documentation page and, in parentheses, to the physical source file it documents.

- [docs/reference/electron/](reference/electron/)
  - [main.cjs.md](reference/electron/main.cjs.md) ([main.cjs](../electron/main.cjs)) — Window, menus, IPC, documents, projects, sessions
  - [preload.cjs.md](reference/electron/preload.cjs.md) ([preload.cjs](../electron/preload.cjs)) — Secure bridge exposed as `window.electronAPI`
  - [atomic-write.cjs.md](reference/electron/atomic-write.cjs.md) ([atomic-write.cjs](../electron/atomic-write.cjs)) — Atomic writes with retries
  - [document-write.cjs.md](reference/electron/document-write.cjs.md) ([document-write.cjs](../electron/document-write.cjs)) — Atomic document save that keeps an outside edit in the history
  - [ai-providers.cjs.md](reference/electron/ai-providers.cjs.md) ([ai-providers.cjs](../electron/ai-providers.cjs)) — AI provider connection layer
  - [project-file.cjs.md](reference/electron/project-file.cjs.md) ([project-file.cjs](../electron/project-file.cjs)) — `.ow` directory and document history
  - [project-owner.cjs.md](reference/electron/project-owner.cjs.md) ([project-owner.cjs](../electron/project-owner.cjs)) — Nearest `.ow` rule, sub-projects, loose documents
  - [project-links.cjs.md](reference/electron/project-links.cjs.md) ([project-links.cjs](../electron/project-links.cjs)) — Markdown files linked from outside the project
  - [project-icon.cjs.md](reference/electron/project-icon.cjs.md) ([project-icon.cjs](../electron/project-icon.cjs)) — Project icon: reading, validating, saving
  - [project-references.cjs.md](reference/electron/project-references.cjs.md) ([project-references.cjs](../electron/project-references.cjs)) — Read-only reference folders outside the project
  - [project-pack.cjs.md](reference/electron/project-pack.cjs.md) ([project-pack.cjs](../electron/project-pack.cjs)) — Shareable project setup: context, instructions, skills
  - [chat-store.cjs.md](reference/electron/chat-store.cjs.md) ([chat-store.cjs](../electron/chat-store.cjs)) — Conversations and attachments
  - [notes-store.cjs.md](reference/electron/notes-store.cjs.md) ([notes-store.cjs](../electron/notes-store.cjs)) — Anchored notes and suggestions
  - [bookmarks-store.cjs.md](reference/electron/bookmarks-store.cjs.md) ([bookmarks-store.cjs](../electron/bookmarks-store.cjs)) — Named anchors in documents, linkable as `file.md#name`
  - [knowledge-index.cjs.md](reference/electron/knowledge-index.cjs.md) ([knowledge-index.cjs](../electron/knowledge-index.cjs)) — Ranked full-text search index (SQLite FTS5) over project documents
  - [knowledge-sync.cjs.md](reference/electron/knowledge-sync.cjs.md) ([knowledge-sync.cjs](../electron/knowledge-sync.cjs)) — Keeps the search index aligned with the project files
  - [knowledge-service.cjs.md](reference/electron/knowledge-service.cjs.md) ([knowledge-service.cjs](../electron/knowledge-service.cjs)) — Main-process client of the search index worker
  - [knowledge-worker.cjs.md](reference/electron/knowledge-worker.cjs.md) ([knowledge-worker.cjs](../electron/knowledge-worker.cjs)) — Worker thread that owns the search index
  - [web-references.cjs.md](reference/electron/web-references.cjs.md) ([web-references.cjs](../electron/web-references.cjs)) — Web pages saved with a Markdown copy in .ow/web (the @web folder)
  - [shared-knowledge.cjs.md](reference/electron/shared-knowledge.cjs.md) ([shared-knowledge.cjs](../electron/shared-knowledge.cjs)) — Which other projects the relevance search also covers
  - [project-graph.cjs.md](reference/electron/project-graph.cjs.md) ([project-graph.cjs](../electron/project-graph.cjs)) — Which projects of the Home network are connected (affinity by meaning)
  - [search-merge.cjs.md](reference/electron/search-merge.cjs.md) ([search-merge.cjs](../electron/search-merge.cjs)) — Merges the searches of a question and its synonyms
  - [workspaces-store.cjs.md](reference/electron/workspaces-store.cjs.md) ([workspaces-store.cjs](../electron/workspaces-store.cjs)) — Workspaces: a named set of projects that filters the list, the Home and the knowledge the assistant and agents reach
  - [dialog-folders.cjs.md](reference/electron/dialog-folders.cjs.md) ([dialog-folders.cjs](../electron/dialog-folders.cjs)) — The last folder used in the Browse dialogs, one per project
  - [text-file.cjs.md](reference/electron/text-file.cjs.md) ([text-file.cjs](../electron/text-file.cjs)) — Reads and saves any text file faithfully (line endings, signature, size limit) for the text reader
  - [system-integration.cjs.md](reference/electron/system-integration.cjs.md) ([system-integration.cjs](../electron/system-integration.cjs)) — Markdown file association and folder entry of the file manager, per platform
  - [private-address.mjs.md](reference/electron/private-address.mjs.md) ([private-address.mjs](../electron/private-address.mjs)) — Network addresses the agents' browser may not reach (local, private, service)
  - [page-capture.cjs.md](reference/electron/page-capture.cjs.md) ([page-capture.cjs](../electron/page-capture.cjs)) — Screenshot of a whole element of a browser page (the whole page with `body`), in several images
  - [gpu-context.cjs.md](reference/electron/gpu-context.cjs.md) ([gpu-context.cjs](../electron/gpu-context.cjs)) — Hidden WebGPU window that computes vectors on the graphics card
  - [gpu-embedder/](reference/electron/gpu-embedder/gpu-embedder.md) ([gpu-embedder/](../electron/gpu-embedder/)) — The page inside the hidden window, with its own preload bridge
  - [semantic-pack.cjs.md](reference/electron/semantic-pack.cjs.md) ([semantic-pack.cjs](../electron/semantic-pack.cjs)) — Downloadable model and runtime for the search by meaning
  - [semantic-embedder-worker.cjs.md](reference/electron/semantic-embedder-worker.cjs.md) ([semantic-embedder-worker.cjs](../electron/semantic-embedder-worker.cjs)) — Thread that runs the embedding model
  - [semantic-embedder.cjs.md](reference/electron/semantic-embedder.cjs.md) ([semantic-embedder.cjs](../electron/semantic-embedder.cjs)) — Turns texts into embedding vectors (WebAssembly)
  - [sessions-store.cjs.md](reference/electron/sessions-store.cjs.md) ([sessions-store.cjs](../electron/sessions-store.cjs)) — Open tabs and drafts on disk; a damaged file is set aside, never overwritten
  - [sessions-warning.cjs.md](reference/electron/sessions-warning.cjs.md) ([sessions-warning.cjs](../electron/sessions-warning.cjs)) — Native warnings for damaged or unreadable session files
  - [memory-store.cjs.md](reference/electron/memory-store.cjs.md) ([memory-store.cjs](../electron/memory-store.cjs)) — Project memory entries and file references
  - [folder-marks.cjs.md](reference/electron/folder-marks.cjs.md) ([folder-marks.cjs](../electron/folder-marks.cjs)) — Marks on folders: reference kinds and exclusion from search
  - [decision-status.cjs.md](reference/electron/decision-status.cjs.md) ([decision-status.cjs](../electron/decision-status.cjs)) — Superseded and deprecated decision records in searches
  - [relations.cjs.md](reference/electron/relations.cjs.md) ([relations.cjs](../electron/relations.cjs)) — Explicit relations between documents, decisions and memory entries
  - [global-memory.cjs.md](reference/electron/global-memory.cjs.md) ([global-memory.cjs](../electron/global-memory.cjs)) — Global memory, by workspace
  - [skills-store.cjs.md](reference/electron/skills-store.cjs.md) ([skills-store.cjs](../electron/skills-store.cjs)) — Writing skills: global and project libraries
  - [project-tools.cjs.md](reference/electron/project-tools.cjs.md) ([project-tools.cjs](../electron/project-tools.cjs)) — File tools for the assistant (listing, reading, creating; the search lives in `project-search.cjs`)
  - [project-search.cjs.md](reference/electron/project-search.cjs.md) ([project-search.cjs](../electron/project-search.cjs)) — Text and regular-expression search shared by the assistant and the MCP server
  - [markdown-plain.cjs.md](reference/electron/markdown-plain.cjs.md) ([markdown-plain.cjs](../electron/markdown-plain.cjs)) — Plain text of a document, for anchoring quotations
  - [markdown-tokens.cjs.md](reference/electron/markdown-tokens.cjs.md) ([markdown-tokens.cjs](../electron/markdown-tokens.cjs)) — Markdown tokenizer with the editor's extensions
  - [markdown-images.cjs.md](reference/electron/markdown-images.cjs.md) ([markdown-images.cjs](../electron/markdown-images.cjs)) — Images of a document found and rewritten through the tokens
  - [export-documents.cjs.md](reference/electron/export-documents.cjs.md) ([export-documents.cjs](../electron/export-documents.cjs)) — Several Markdown documents into one PDF or DOCX (assistant tool)
  - [markdown-embed.cjs.md](reference/electron/markdown-embed.cjs.md) ([markdown-embed.cjs](../electron/markdown-embed.cjs)) — Self-contained Markdown export with embedded images
  - [markdown-extract.cjs.md](reference/electron/markdown-extract.cjs.md) ([markdown-extract.cjs](../electron/markdown-extract.cjs)) — The reverse: base64 images become files beside the document
  - [openai-chat.cjs.md](reference/electron/openai-chat.cjs.md) ([openai-chat.cjs](../electron/openai-chat.cjs)) — Codec of the OpenAI-compatible chat protocol: request body, messages and stream reading
  - [provider-descriptors.cjs.md](reference/electron/provider-descriptors.cjs.md) ([provider-descriptors.cjs](../electron/provider-descriptors.cjs)) — OpenAI-compatible services described as data (URL, token, parameter names)
  - [model-choice.cjs.md](reference/electron/model-choice.cjs.md) ([model-choice.cjs](../electron/model-choice.cjs)) — The AI model chosen for a project or a conversation, applied on top of the general settings
  - [unicode-text.cjs.md](reference/electron/unicode-text.cjs.md) ([unicode-text.cjs](../electron/unicode-text.cjs)) — Text styled with look-alike Unicode characters, converted both ways with Markdown
  - [temperature.cjs.md](reference/electron/temperature.cjs.md) ([temperature.cjs](../electron/temperature.cjs)) — The temperature level converted into each provider's degrees, with its style hint
  - [document-images.cjs.md](reference/electron/document-images.cjs.md) ([document-images.cjs](../electron/document-images.cjs)) — Images following a document that is moved
  - [pdf-import.cjs.md](reference/electron/pdf-import.cjs.md) ([pdf-import.cjs](../electron/pdf-import.cjs)) — PDF text extraction with the images in place
  - [fonts.cjs.md](reference/electron/fonts.cjs.md) ([fonts.cjs](../electron/fonts.cjs)) — Google Fonts downloaded and kept in the app data
  - [file-clipboard.cjs.md](reference/electron/file-clipboard.cjs.md) ([file-clipboard.cjs](../electron/file-clipboard.cjs)) — Files copied and cut through the system clipboard
  - [browser-history.cjs.md](reference/electron/browser-history.cjs.md) ([browser-history.cjs](../electron/browser-history.cjs)) — History of the built-in browser, per project
  - [images.cjs.md](reference/electron/images.cjs.md) ([images.cjs](../electron/images.cjs)) — Image downloads, screenshots, normalization
  - [mcp-server.cjs.md](reference/electron/mcp-server.cjs.md) ([mcp-server.cjs](../electron/mcp-server.cjs)) — MCP server for external agents, on stdio or HTTP
  - [mcp-http.cjs.md](reference/electron/mcp-http.cjs.md) ([mcp-http.cjs](../electron/mcp-http.cjs)) — HTTP transport of the MCP server, started by the app
  - [dropped-duplicates.cjs.md](reference/electron/dropped-duplicates.cjs.md) ([dropped-duplicates.cjs](../electron/dropped-duplicates.cjs)) — A file given twice in one drop is saved once
  - [mcp-bridge.cjs.md](reference/electron/mcp-bridge.cjs.md) ([mcp-bridge.cjs](../electron/mcp-bridge.cjs)) — Local bridge from the MCP server to the running app
  - [mcp-servers-store.cjs.md](reference/electron/mcp-servers-store.cjs.md) ([mcp-servers-store.cjs](../electron/mcp-servers-store.cjs)) — Servers the assistant connects to as an MCP client: global and per project, encrypted credentials, trust of project servers
  - [mcp-client.cjs.md](reference/electron/mcp-client.cjs.md) ([mcp-client.cjs](../electron/mcp-client.cjs)) — MCP client on the official SDK: stdio and HTTP, lazy start, timeouts
  - [mcp-oauth.cjs.md](reference/electron/mcp-oauth.cjs.md) ([mcp-oauth.cjs](../electron/mcp-oauth.cjs)) — OAuth sign-in for MCP services: discovery, PKCE with a local redirect, token refresh
  - [browser-auth.cjs.md](reference/electron/browser-auth.cjs.md) ([browser-auth.cjs](../electron/browser-auth.cjs)) — HTTP sign-in of the pages of the internal browser
  - [browser-passwords.cjs.md](reference/electron/browser-passwords.cjs.md) ([browser-passwords.cjs](../electron/browser-passwords.cjs)) — saved passwords of the internal browser: encrypted store, form capture in an isolated world, filling
  - [mcp-service.cjs.md](reference/electron/mcp-service.cjs.md) ([mcp-service.cjs](../electron/mcp-service.cjs)) — The MCP client as the assistant sees it: tools offered, confirmation before a call, limits
  - [path-compare.cjs.md](reference/electron/path-compare.cjs.md) ([path-compare.cjs](../electron/path-compare.cjs)) — Platform-aware path comparison
  - [document-owners.cjs.md](reference/electron/document-owners.cjs.md) ([document-owners.cjs](../electron/document-owners.cjs)) — Which window edits which document: one at a time
  - [chat-runs.cjs.md](reference/electron/chat-runs.cjs.md) ([chat-runs.cjs](../electron/chat-runs.cjs)) — Who is working on which conversation, and what the other windows see
  - [layout-merge.cjs.md](reference/electron/layout-merge.cjs.md) ([layout-merge.cjs](../electron/layout-merge.cjs)) — Merge of bubble positions into the remembered arrangement, done by the core
  - [event-bus.cjs.md](reference/electron/event-bus.cjs.md) ([event-bus.cjs](../electron/event-bus.cjs)) — Where events to the windows are sent from: to all, to a project, to the focused window, to a page
  - [window-context.cjs.md](reference/electron/window-context.cjs.md) ([window-context.cjs](../electron/window-context.cjs)) — The project open in a window and the stores that depend on it
  - [menu.cjs.md](reference/electron/menu.cjs.md) ([menu.cjs](../electron/menu.cjs)) — Native application menu
  - [updates.cjs.md](reference/electron/updates.cjs.md) ([updates.cjs](../electron/updates.cjs)) — Latest version from the GitHub releases
  - [projects.cjs.md](reference/electron/projects.cjs.md) ([projects.cjs](../electron/projects.cjs)) — Recently opened projects
  - [i18n.cjs.md](reference/electron/i18n.cjs.md) ([i18n.cjs](../electron/i18n.cjs)) — Main-process translations
- [docs/reference/src/](reference/src/)
  - [App.jsx.md](reference/src/App.jsx.md) ([App.jsx](../src/App.jsx)) — Workspace state, tabs, panels, session persistence
  - [main.jsx.md](reference/src/main.jsx.md) ([main.jsx](../src/main.jsx)) — React entry point
  - [appearance.js.md](reference/src/appearance.js.md) ([appearance.js](../src/appearance.js)) — Theme, colors, editor preferences
  - [styles.css.md](reference/src/styles.css.md) ([styles.css](../src/styles.css)) — Global stylesheet
  - [hooks.md](reference/src/hooks.md) ([useDocumentFileCommands.js](../src/hooks/useDocumentFileCommands.js), [useSharedChatRun.js](../src/hooks/useSharedChatRun.js)) — Document and file commands hook; the assistant's work seen from another window
  - [i18n/](reference/src/i18n/)
    - [i18n.md](reference/src/i18n/i18n.md) ([index.js](../src/i18n/index.js)) — Translation runtime index
    - [locales/](reference/src/i18n/locales/)
      - [de.json.md](reference/src/i18n/locales/de.json.md) ([de.json](../src/i18n/locales/de.json)) — German strings
      - [es.json.md](reference/src/i18n/locales/es.json.md) ([es.json](../src/i18n/locales/es.json)) — Spanish strings
      - [fr.json.md](reference/src/i18n/locales/fr.json.md) ([fr.json](../src/i18n/locales/fr.json)) — French strings
      - [it.json.md](reference/src/i18n/locales/it.json.md) ([it.json](../src/i18n/locales/it.json)) — Italian strings
      - [pt.json.md](reference/src/i18n/locales/pt.json.md) ([pt.json](../src/i18n/locales/pt.json)) — Portuguese strings
  - [lib/](reference/src/lib/)
    - [lib.md](reference/src/lib/lib.md) — Index of the `src/lib` helpers
    - [aiOptions.js.md](reference/src/lib/aiOptions.js.md) ([aiOptions.js](../src/lib/aiOptions.js)) — Provider option helpers
    - [aiTools.js.md](reference/src/lib/aiTools.js.md) ([aiTools.js](../src/lib/aiTools.js)) — Tool catalog and execution layer, recursive `list_directory`, `describe_image`
    - [alertExtension.js.md](reference/src/lib/alertExtension.js.md) ([alertExtension.js](../src/lib/alertExtension.js)) — GitHub alerts (`[!NOTE]`…) in blockquotes
    - [anchoring.js.md](reference/src/lib/anchoring.js.md) ([anchoring.js](../src/lib/anchoring.js)) — Text anchoring for notes
    - [annotationExtension.js.md](reference/src/lib/annotationExtension.js.md) ([annotationExtension.js](../src/lib/annotationExtension.js)) — Find highlights and note markers
    - [bookmarkExtension.js.md](reference/src/lib/bookmarkExtension.js.md) ([bookmarkExtension.js](../src/lib/bookmarkExtension.js)) — Bookmarks drawn in the text
    - [bookmarkLinks.js.md](reference/src/lib/bookmarkLinks.js.md) ([bookmarkLinks.js](../src/lib/bookmarkLinks.js)) — Links to bookmarks and headings
    - [chatAttachments.js.md](reference/src/lib/chatAttachments.js.md) ([chatAttachments.js](../src/lib/chatAttachments.js)) — Chat attachments and token usage
    - [documentStats.js.md](reference/src/lib/documentStats.js.md) ([documentStats.js](../src/lib/documentStats.js)) — Word, sentence and reading-time statistics of a document
    - [documentExport.js.md](reference/src/lib/documentExport.js.md) ([documentExport.js](../src/lib/documentExport.js)) — Print and exports of a document, open in a tab or only on disk
    - [documentSchema.js.md](reference/src/lib/documentSchema.js.md) ([documentSchema.js](../src/lib/documentSchema.js)) — The extensions that read a document from Markdown and write it back
    - [safeWriteExtensions.js.md](reference/src/lib/safeWriteExtensions.js.md) ([safeWriteExtensions.js](../src/lib/safeWriteExtensions.js)) — Corrections where saving lost or changed text
    - [editorInsert.js.md](reference/src/lib/editorInsert.js.md) ([editorInsert.js](../src/lib/editorInsert.js)) — Markdown inserted into the editor in place of a range
    - [embeddedImages.js.md](reference/src/lib/embeddedImages.js.md) ([embeddedImages.js](../src/lib/embeddedImages.js)) — Embedded base64 images collapsed for display
    - [exportHtml.js.md](reference/src/lib/exportHtml.js.md) ([exportHtml.js](../src/lib/exportHtml.js)) — HTML for PDF, print and DOCX: real anchors and heading ids
    - [fonts.js.md](reference/src/lib/fonts.js.md) ([fonts.js](../src/lib/fonts.js)) — Editor fonts and the Google Fonts catalog
    - [footnoteExtensions.js.md](reference/src/lib/footnoteExtensions.js.md) ([footnoteExtensions.js](../src/lib/footnoteExtensions.js)) — Footnote references and definitions
    - [imageExtension.js.md](reference/src/lib/imageExtension.js.md) ([imageExtension.js](../src/lib/imageExtension.js)) — Tiptap image node, also inside a link
    - [imagePaths.js.md](reference/src/lib/imagePaths.js.md) ([imagePaths.js](../src/lib/imagePaths.js)) — Document-relative image paths and link resolution
    - [externalChanges.js.md](reference/src/lib/externalChanges.js.md) ([externalChanges.js](../src/lib/externalChanges.js)) — Merge of outside changes by blocks
    - [inlineDiff.js.md](reference/src/lib/inlineDiff.js.md) ([inlineDiff.js](../src/lib/inlineDiff.js)) — Word-level differences for the review
    - [keepSelectionExtension.js.md](reference/src/lib/keepSelectionExtension.js.md) ([keepSelectionExtension.js](../src/lib/keepSelectionExtension.js)) — Selection kept visible without focus
    - [layout.js.md](reference/src/lib/layout.js.md) ([layout.js](../src/lib/layout.js)) — Panel widths and persistence
    - [droppedFiles.js.md](reference/src/lib/droppedFiles.js.md) ([droppedFiles.js](../src/lib/droppedFiles.js)) — The files of a drop, each listed once
    - [lineDiff.js.md](reference/src/lib/lineDiff.js.md) ([lineDiff.js](../src/lib/lineDiff.js)) — Line-level diff
    - [diffLines.js.md](reference/src/lib/diffLines.js.md) ([diffLines.js](../src/lib/diffLines.js)) — Line-level diff without dependencies
    - [revisionConflict.js.md](reference/src/lib/revisionConflict.js.md) ([revisionConflict.js](../src/lib/revisionConflict.js)) — What changed, when an agent's rewrite is refused
    - [merge3.js.md](reference/src/lib/merge3.js.md) ([merge3.js](../src/lib/merge3.js)) — Three-way merge of blocks
    - [listItemExtension.js.md](reference/src/lib/listItemExtension.js.md) ([listItemExtension.js](../src/lib/listItemExtension.js)) — List items indented by their marker
    - [markdownSyntax.js.md](reference/src/lib/markdownSyntax.js.md) ([markdownSyntax.js](../src/lib/markdownSyntax.js)) — Destination, text and title of links and images, written correctly
    - [markExtensions.js.md](reference/src/lib/markExtensions.js.md) ([markExtensions.js](../src/lib/markExtensions.js)) — Safe writing of the Markdown marks
    - [mathExtensions.js.md](reference/src/lib/mathExtensions.js.md) ([mathExtensions.js](../src/lib/mathExtensions.js)) — LaTeX formulas kept as written
    - [mcpRequests.js.md](reference/src/lib/mcpRequests.js.md) ([mcpRequests.js](../src/lib/mcpRequests.js)) — Agent requests applied to the open editor, and to the workspace (opening a document or a project, a task for the assistant)
    - [pathCompare.js.md](reference/src/lib/pathCompare.js.md) ([pathCompare.js](../src/lib/pathCompare.js)) — Platform-aware path comparison in the interface
    - [pendingChangesExtension.js.md](reference/src/lib/pendingChangesExtension.js.md) ([pendingChangesExtension.js](../src/lib/pendingChangesExtension.js)) — Assistant edits marked for review
    - [rejectedEdits.js.md](reference/src/lib/rejectedEdits.js.md) ([rejectedEdits.js](../src/lib/rejectedEdits.js)) — Edits the user rejected, so the assistant does not redo them
    - [rejectedStore.js.md](reference/src/lib/rejectedStore.js.md) ([rejectedStore.js](../src/lib/rejectedStore.js)) — The shared store of rejections, kept in the preferences
    - [preferences.js.md](reference/src/lib/preferences.js.md) ([preferences.js](../src/lib/preferences.js)) — Interface preferences in the app data
    - [projectIcons.js.md](reference/src/lib/projectIcons.js.md) ([projectIcons.js](../src/lib/projectIcons.js)) — Project icons: reading, caching, choosing
    - [animatedIcon.js.md](reference/src/lib/animatedIcon.js.md) ([animatedIcon.js](../src/lib/animatedIcon.js)) — Decodes animated GIF/WebP icons of the Home graph and picks the frame by time
    - [snippetMarkdown.js.md](reference/src/lib/snippetMarkdown.js.md) ([snippetMarkdown.js](../src/lib/snippetMarkdown.js)) — Reads the Markdown of a search excerpt into styled pieces, keeping the found words highlighted
    - [textSearch.js.md](reference/src/lib/textSearch.js.md) ([textSearch.js](../src/lib/textSearch.js)) — Search and replace in a plain text (text reader)
    - [chatResume.js.md](reference/src/lib/chatResume.js.md) ([chatResume.js](../src/lib/chatResume.js)) — Resumes an interrupted assistant turn from its last saved step
    - [graphLayoutStore.js.md](reference/src/lib/graphLayoutStore.js.md) ([graphLayoutStore.js](../src/lib/graphLayoutStore.js)) — Remembers the positions of the projects in the Home network between launches
    - [graphProjection.js.md](reference/src/lib/graphProjection.js.md) ([graphProjection.js](../src/lib/graphProjection.js)) — Perspective projection of the project network, so it can be turned in space (yaw and pitch)
    - [svgIcon.js.md](reference/src/lib/svgIcon.js.md) ([svgIcon.js](../src/lib/svgIcon.js)) — Gives SVG project icons an explicit size so the graph frames them like the list
    - [graphLayout.js.md](reference/src/lib/graphLayout.js.md) ([graphLayout.js](../src/lib/graphLayout.js)) — Physics of the Home network of projects
    - [graphRenderer.js.md](reference/src/lib/graphRenderer.js.md) ([graphRenderer.js](../src/lib/graphRenderer.js)) — WebGL2 drawing of the Home network
    - [queryExpansion.js.md](reference/src/lib/queryExpansion.js.md) ([queryExpansion.js](../src/lib/queryExpansion.js)) — Synonyms of a search asked to the language model
    - [folderMarks.js.md](reference/src/lib/folderMarks.js.md) ([folderMarks.js](../src/lib/folderMarks.js)) — How the interface shows the folder marks: label, icon and colour
    - [toolLoop.js.md](reference/src/lib/toolLoop.js.md) ([toolLoop.js](../src/lib/toolLoop.js)) — Reasoning, step limit and automatic continuation: project choices over the general ones
    - [searchStages.js.md](reference/src/lib/searchStages.js.md) ([searchStages.js](../src/lib/searchStages.js)) — Rules for the stages of a search that arrives little by little: a stage never removes what is shown
    - [synonymCache.js.md](reference/src/lib/synonymCache.js.md) ([synonymCache.js](../src/lib/synonymCache.js)) — Remembers the synonyms already asked to the model
    - [quickActions.js.md](reference/src/lib/quickActions.js.md) ([quickActions.js](../src/lib/quickActions.js)) — Chat quick actions and their defaults
    - [rawMarkdownExtensions.js.md](reference/src/lib/rawMarkdownExtensions.js.md) ([rawMarkdownExtensions.js](../src/lib/rawMarkdownExtensions.js)) — Front matter and HTML kept as raw text
    - [readerMode.js.md](reference/src/lib/readerMode.js.md) ([readerMode.js](../src/lib/readerMode.js)) — Article extraction, reading view, save as Markdown
    - [researchAgent.js.md](reference/src/lib/researchAgent.js.md) ([researchAgent.js](../src/lib/researchAgent.js)) — Research assistant: a second model that explores the project and reports back
    - [searchExtension.js.md](reference/src/lib/searchExtension.js.md) ([searchExtension.js](../src/lib/searchExtension.js)) — Find and replace engine
    - [selectionText.js.md](reference/src/lib/selectionText.js.md) ([selectionText.js](../src/lib/selectionText.js)) — Text of the editor selection
    - [skills.js.md](reference/src/lib/skills.js.md) ([skills.js](../src/lib/skills.js)) — Writing skills helpers
    - [smartDashesExtension.js.md](reference/src/lib/smartDashesExtension.js.md) ([smartDashesExtension.js](../src/lib/smartDashesExtension.js)) — Dashes and ellipsis typed in the editor
    - [svgRaster.js.md](reference/src/lib/svgRaster.js.md) ([svgRaster.js](../src/lib/svgRaster.js)) — An SVG rasterised to a PNG for the chat
    - [providerIcon.js.md](reference/src/lib/providerIcon.js.md) ([providerIcon.js](../src/lib/providerIcon.js)) — Custom provider icon: an image scaled to a small PNG data URL
    - [temperature.js.md](reference/src/lib/temperature.js.md) ([temperature.js](../src/lib/temperature.js)) — The temperature level (0–1), its bands and its labels
    - [textFormat.js.md](reference/src/lib/textFormat.js.md) ([textFormat.js](../src/lib/textFormat.js)) — Names of the Unicode text styles, conversion losses in words, undoable replacement in a text field
    - [textAlignExtension.js.md](reference/src/lib/textAlignExtension.js.md) ([textAlignExtension.js](../src/lib/textAlignExtension.js)) — Text alignment saved as aligned blocks
    - [toasts.js.md](reference/src/lib/toasts.js.md) ([toasts.js](../src/lib/toasts.js)) — Notification store: four levels, de-duplication, console diagnostics
    - [toolOptions.js.md](reference/src/lib/toolOptions.js.md) ([toolOptions.js](../src/lib/toolOptions.js)) — The assistant tool groups as the settings show them
    - [updateSchedule.js.md](reference/src/lib/updateSchedule.js.md) ([updateSchedule.js](../src/lib/updateSchedule.js)) — When the app checks for a new version
    - [agentTabAccess.js.md](reference/src/lib/agentTabAccess.js.md) ([agentTabAccess.js](../src/lib/agentTabAccess.js)) — Saved permissions for external agents to look at the user's tab, by page or by domain
    - [pageOutline.js.md](reference/src/lib/pageOutline.js.md) ([pageOutline.js](../src/lib/pageOutline.js)) — Outline of a web page: its parts with their CSS selectors, for a screenshot of one part
    - [webIsolation.js.md](reference/src/lib/webIsolation.js.md) ([webIsolation.js](../src/lib/webIsolation.js)) — Web isolation: the separate browser session of the agents' tabs
    - [webAddress.js.md](reference/src/lib/webAddress.js.md) ([webAddress.js](../src/lib/webAddress.js)) — Which web addresses the assistant and the agents may open
    - [webReferences.js.md](reference/src/lib/webReferences.js.md) ([webReferences.js](../src/lib/webReferences.js)) — Save and refresh web pages as references of the project
  - [components/](reference/src/components/)
    - [components.md](reference/src/components/components.md) — Index of all components
    - [pages/](reference/src/components/pages/) — One page per component, named after its file; each page links to the component it documents.

## Privacy and Data

Settings, sessions, window state, the interface preferences, the installed fonts, the last version checked for updates, and the encrypted Ollama Cloud, OpenRouter, and Gemini API keys are stored in Electron's user data directory.

Document text is sent only to the enabled AI provider when a message is submitted. With local Ollama, data does not leave the computer.

Web browsing by the assistant is off by default; when it is on, the searches and the addresses go through DuckDuckGo and the pages, while the sites the user opens in a browser tab are visited as usual. The built-in browser keeps a history per project, the assistant's navigations in a separate one ([browser-history.cjs](reference/electron/browser-history.cjs.md)). The MCP server never writes to the document files: it reads the project, leaves notes, suggestions and bookmarks in `.ow`, can create documents and folders on request, and its edits to the documents open in the editor are applied to the editor and stay marked for the user to accept or reject; a read-only mode removes every writing tool ([mcp-server.cjs](reference/electron/mcp-server.cjs.md)). The bridge it uses listens only on `127.0.0.1`, requires a token, and accepts a request only for the project that is open; the HTTP transport does the same, with a token of its own that can be renewed.

## Releases

Pushing a tag such as `v0.2.0` starts the GitHub Actions `Build Desktop App` workflow. The workflow updates the version in `package.json`, creates the Windows installer, Linux AppImage and DEB packages, and the macOS DMG, and attaches them to a GitHub Release.

The workflow can also be started manually by choosing a patch, minor, or major version bump.

To create packages locally:

```bash
npm run dist:desktop
npm run dist:mac
npm run dist:linux
```

## Documentation Coverage

Every documented module of the source tree is listed above with a reference page under `docs/reference/`, in its real directory hierarchy. A compact list of the modules and of the checks is in [coverage.md](reference/coverage.md).

- The Electron main-process modules (`electron/`), each with its own page.
- The renderer modules and helpers (`src/App.jsx`, `src/main.jsx`, `src/appearance.js`, `src/styles.css`, `src/hooks/`, `src/i18n/`, `src/lib/`).
- The React components (`src/components/`), one page per component, indexed in [components.md](reference/src/components/components.md).

Not documented, and therefore not listed: `src/app.js` (empty placeholder file) and the provider logo assets in `src/assets/provider-logos/`.
