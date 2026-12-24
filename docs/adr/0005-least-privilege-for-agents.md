# 0005. Agents get the least access that does the job, and the user grants more

Status: Accepted · 2026-12-15 · Postulate

## Context

Agents read documents, run searches, browse the web and call connected services. What they read can contain instructions written by someone else (a web page, a file, a tool result); what they reach, a prompt injection can reach. The user must be able to say, and see, what an agent may touch.

## Decision

1. **Scope.** By default an agent reaches the documents of the open project, the documents linked to it and the ones open in the editor. Reference folders and other projects are read-only. The project's own `.ow` folder is not reachable, apart from the instructions, which the user is asked about.
2. **Anything wider is granted by the user**, per request, per page, per folder or for good, and the grant is visible and revocable (for example the Web isolation list, the References list).
3. **Opt in and switches.** External agents are off until the user turns them on; read-only mode removes every writing tool; the local server listens on `127.0.0.1` only and needs a token.
4. **Content is data, not instruction.** Text read from a document, a page or a tool is never followed as a command; the only instructions are the user's request and the project instructions the author wrote in `.ow`.
5. **Isolation by default.** Tabs opened by agents use a separate in-memory browser session, with no cookies or sign-ins of the user.

## Consequences

An agent can do less out of the box, and the user is sometimes asked. In exchange, the surface exposed to a hostile text is small and each widening is a decision someone made. A convenience that widens access needs a prompt, a visible trace and a way to take it back.

## Where it lives

[Privacy](../guide/privacy.md), [External agents (MCP)](../guide/external-agents.md), [project-references.cjs](../reference/electron/project-references.cjs.md), the Web isolation settings.
