# OpenWriter

**Write. Connect. Create.**

**English** · [Italiano](README.it.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Português](README.pt.md)

[![XERJ Corpus Hub contributor](https://hub.xerj.org/contributors/achilleterzo/badge.svg)](https://hub.xerj.org/contributors/achilleterzo)

**A local-first, document-driven workspace for AI-assisted creation.**

Write a story, run a blog, redesign a website, or plan a physical product. OpenWriter keeps your research, drafts, and decisions together in plain Markdown on your computer. Connect an AI assistant and the tools you use to turn those documents into published work, editable designs, or working prototypes.

[Download OpenWriter](https://github.com/achilleterzo/OpenWriter/releases) · [Run from source](#getting-started) · [Documentation](#documentation)

## Write

A project often starts with a few lines about what you have in mind. As you work, those lines grow into a collection of sources, drafts, specifications, and decisions. OpenWriter lets you edit them visually or work directly in Markdown.

Keep the reasoning alongside the result. If you drop a chapter, change a layout, or revise a specification, a short note explaining why can save you from revisiting the same question months later. You can pick up the work in another session, with another model, or in any editor that reads Markdown.

## Connect

Find a passage by its wording or its meaning. You decide which projects share their knowledge, so an article can draw on a research archive and a sequel can refer to an earlier volume.

Give the assistant a role through project instructions. For an editorial project, you might write this in your context file.

> Act as my editor. Check factual claims against the sources in this project. Flag anything you cannot verify. Keep direct quotations intact and suggest cuts where I repeat myself.

You can also connect applications through the Model Context Protocol (MCP). The tools and permissions a connection provides determine what the assistant can do outside OpenWriter.

## Create

### Run a blog, from research to publication

Keep an editorial calendar, a style guide, and a folder of sources alongside your drafts. Save web pages for offline research, then ask the assistant to check a new article against your notes and find related posts worth linking.

With a compatible MCP connection to your publishing platform, you can send the article to your CMS as a draft, review the preview, and publish it directly from OpenWriter. The next time you revisit the subject, the sources and editorial decisions are still in your project.

### Turn a portfolio into a design brief and editable layouts

In a portfolio redesign we worked on, the artist sold paintings by quotation. We asked the assistant to explore the existing site, read the artist's biography, and document how visitors discovered a work and requested a quote. The browser tools can capture an entire page or a single element for visual reference.

We kept the findings in one Markdown file and the design direction in another. With OpenPencil connected through MCP, the assistant produced editable desktop and mobile layouts, including a catalogue and an artwork page. Whether to display prices remained an open question for the artist.

An early layout repeated the year and dimensions of each painting in three places. We kept them in a single table and recorded the reason in the design notes. Whoever builds the site can now see why that table is there.

### Coordinate a device, its interface, and its firmware

Imagine designing an ESP32 device with a touchscreen. The display specification gives the designer a canvas size, the electronics engineer a connector and pin assignment to check, and the firmware developer a resolution and color format to support.

With suitable integrations, you could use OpenPencil for the interface, a PCB design tool for the electronics, and a coding agent for the LVGL implementation. If the display changes from 320 × 240 to 480 × 320, ask the assistant to trace the impact across the documents and prepare a review checklist for each discipline.

## How agents work together

OpenWriter can act as both an MCP client and an MCP server.

| Connection | What it lets you do |
| --- | --- |
| OpenWriter connects to an external MCP server | Give the built-in assistant tools from another application, such as OpenPencil, to work on a design. |
| An external agent connects to OpenWriter's MCP server | Let Claude Code, Codex, OpenCode, or an IDE client search project knowledge, edit documents, and delegate work to the built-in assistant. |

To connect an external agent, copy the configuration from **Settings → Agents (MCP)** into the client.

For example, while a coding agent implements a feature, it can call `ask_agent` to have OpenWriter draft the corresponding guide in parallel. The request opens a chat attributed to the calling agent and uses the project's instructions, skills, and memory. The caller can find that conversation with `list_chats` and check its latest messages with `read_chat`.

Both agents can use `search_knowledge` to retrieve relevant passages, including material from other projects you choose to share. A guide can draw on the source project's documentation even when that project is closed. You can review edits in the editor and accept or reject them.

## Workspace features


**Write.** Rich-text editing with Markdown as the native format, a source view, find and replace, notes and bookmarks, document history, DOCX and PDF import, export to DOCX, PDF, or a self-contained Markdown file, and a text reader for any other text file. → [Documents and the editor](docs/guide/documents-and-editor.md)

**Delegate and review.** An assistant that proofreads, rewrites, summarizes, and edits, with quick actions, writing skills, project memory, and several AI providers (Ollama, Ollama Cloud, OpenRouter, Codex, Claude, Gemini). Messages written while it works wait in a queue or are injected into the work in progress. Quick actions are yours to edit, and a project can have its own, imported in one go from another project. Every edit is applied in place and marked for you to accept or reject. You can also enable automatic acceptance and saving per project. The writing temperature and how much the assistant may do are set per project, and an interrupted turn can be resumed from its last step. → [The assistant](docs/guide/assistant.md)

**Find.** Search by words and by meaning, in a project or across all of them, with a model that runs on your computer and is downloaded only if you ask for it. A whole-words switch turns it into an exact search when you want a name, an expression, or a quotation as it stands. When the computer has more than one graphics card, you choose which one the search by meaning uses. Pages from the web can be saved into a project and searched offline. → [Knowledge](docs/guide/knowledge.md)

**See everything at once.** The Projects Home is a network of all your projects, linked when their contents are close in meaning, with a search that works like an agent's and bubbles that light up in traffic-light colours by relevance. → [Projects Home](docs/guide/projects-home.md)

**Organize.** Projects with a file explorer, sub-projects, linked documents, and their own icon. Workspaces filter which projects you, the assistant, and the agents see. → [Projects](docs/guide/projects.md) · [Workspaces](docs/guide/workspaces.md)

**Share knowledge selectively.** Choose which projects to index and which can share passages with other projects. → [External agents (MCP)](docs/guide/external-agents.md)

**Integrate.** File associations and the folder entry of the file manager, a built-in browser with a reader view, several windows on different projects, updates on your schedule. → [The application and the system](docs/guide/system.md)

The interface is available in English, Italian, French, Spanish, German, and Portuguese, with themes, accent colors, and typography you can change.

## Privacy

You can write, organize projects, take notes, and search by keyword without an account or an AI provider. Semantic search runs locally on your CPU or a GPU you select. The model pack downloads on request, and the index and vectors stay on your computer.

Choose a local Ollama model for local inference. When you use a remote model, an external agent, or a connected tool, the content included in its requests can leave your computer. Consider what a screenshot or document excerpt contains before sharing it.

The built-in MCP server is optional, listens on `127.0.0.1`, and requires a token. See the [privacy guide](docs/guide/privacy.md) for details.

## Getting started

Built with Electron, React, Vite, Tailwind CSS, and Tiptap.

OpenWriter runs on Windows (installer), macOS (DMG), and Linux (AppImage, DEB). Ready-made builds are on the [releases page](https://github.com/achilleterzo/OpenWriter/releases); building it yourself takes the steps below.

Requirements: Node.js 22 or newer and npm. Run the commands below in the folder where you cloned the repository, whatever you called it:

```bash
npm install
npm run dev
```

The development command starts Vite and opens the Electron application. Changes in `src/` reload automatically. Changes in `electron/` require restarting the development command. The file associations and the folder entry are not registered in the development version. Install a build to try them.

Unit tests run with `npm run test:unit`. The command `npm test` also runs the production build. A few of the semantic tests run against the real model and are skipped unless `OW_SEMANTIC_PACK` points to an installed pack folder.

To create and run a production build locally:

```bash
npm run build
npm start
```

## Documentation

- [Technical documentation](docs/README.md): the architecture, the project storage, the assistant tools, the development workflow, and the release process, with a reference page for every source file.
- The feature guides, one page per area: [documents and the editor](docs/guide/documents-and-editor.md), [the assistant](docs/guide/assistant.md), [external agents (MCP)](docs/guide/external-agents.md), [projects](docs/guide/projects.md), [Projects Home](docs/guide/projects-home.md), [workspaces](docs/guide/workspaces.md), [knowledge](docs/guide/knowledge.md), [the application and the system](docs/guide/system.md), [privacy](docs/guide/privacy.md).
- [Design notes](docs/design/workspaces.md): decisions taken before building.

All the project documentation in `docs/` was produced with OpenWriter itself, using its editor and AI assistant.

## Building and releasing

```bash
npm run dist:desktop  # Windows
npm run dist:mac      # macOS
npm run dist:linux    # Linux
```

Pushing a `v*` tag, or starting the `Build Desktop App` workflow by hand, lints, tests, builds the Windows, Linux, and macOS packages, and publishes them as GitHub Release assets. The steps are in [the technical documentation](docs/README.md#releases).

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the project layout, code conventions, documentation requirements, and bug reporting guidelines.

Before opening a pull request, please run:

```bash
npm run lint
npm test
```

Please keep changes focused and include a clear description of the user-facing behavior they affect.

## License

OpenWriter is released under the MIT License. See [LICENSE](LICENSE) for the full license terms.

## Support

If you find this project useful and want to support its development:

[![Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/achilleterb)

