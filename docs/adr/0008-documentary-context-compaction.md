# 0008. Context compaction through a session state document

Status: Accepted · 2026-12-15 · Builds on [0002](0002-local-first-plain-files.md), [0003](0003-markdown-documents-belong-to-the-user.md) and [0004](0004-the-user-decides.md)

## Context

Today the whole history of a chat is sent to the model at every request. Only the results of tools are pruned: the most recent stay whole up to 80,000 characters, older ones are cut to 500 characters with a note telling the model to call the tool again. That is enough for *reads*, because the file is still there; it loses the *intention*: why A and not B, what is done, what is missing, what the user corrected or ruled out. There is no compaction of the conversation, and the count of tokens does not tell cached from uncached ones.

A free-text summary written by the model has known faults: it loses detail at every round (a summary of a summary), it cannot be checked, and it favours what has to be done over what was decided against.

## Decision

Compaction is **documentary**: a Markdown file the user can open and correct, not a hidden summary.

1. **Layers of persistence.**

   | Layer | Scope | Where |
   |---|---|---|
   | Conversation | The whole history, never modified | `.ow/chat/<id>.json` |
   | Session state | The working state of one chat | `.ow/chat/<id>.state.md` |
   | Project memory | Durable knowledge shared by the chats | `.ow/memory.json` |
   | ADR | Formalised, versioned design decisions | `docs/adr` (or the project's own) |

   The state file is not a document of the project: it sits in `.ow`, beside the conversation, and follows it when it is copied or deleted. A fact that outlives the session is **promoted** to the memory, proposed by the agent and confirmed by the user. An ADR is written only on the user's request.

2. **Context in three blocks, ordered by how often they change.** (a) System prompt, tools and project instructions; (b) the session state; (c) the recent conversation and the recent results of tools. Compaction touches (b) and (c) and keeps the static prefix (a) intact, as far as the provider allows.

3. **No recursive summaries.** Each update *integrates* the previous state with the messages that came after it. The file records up to which message it covers (`coveredUpTo`), and every item cites the messages it comes from. The conversation stays whole, so an item can be checked against the original.

4. **Sections.** Goal of the session; decisions and their reasons; operations completed; documents and artifacts produced, with the date of the last reading; pending work and errors; and two sections that must not be lost:
   - **Corrections and preferences**: what the user asked to change or to do differently, quoted word for word, with the message.
   - **Discarded alternatives**: what was ruled out, and why.

   An item of those two sections is never deleted: it can only be marked superseded, with the reference to the item that replaces it. The original request of the user is kept whole.

5. **Who writes it.** A dedicated, cheap, possibly local model, with a bounded task and structured output: a **patch** per section (add, replace with a reference, close), not a rewrite. The model is the one chosen in the settings, like the research assistant. The saving must be measured, not assumed.

6. **Introduced in steps.** (1) Measure: read and show the cached tokens where the provider reports them. (2) **Shadow mode**: the state is produced at a threshold and shown, but the history is *not* replaced, to judge quality and drift on real chats. (3) Replacement of the old turns by the state, with the three blocks in order. (4) Promotion to the project memory. A step is taken only when the previous one has proved sound.

## Consequences

The user sees and can correct what the agent believes about the session, the history stays verifiable, and a long chat stops growing without losing the reasons behind it. Rewriting the state invalidates the provider cache from block (b) on, so it is done at a threshold, not at every turn. The main risk is **drift and the loss of implicit intentions**; the sections of point 4, the verbatim quotes, the references to messages and the shadow mode exist to catch it, and it is tested on real conversations (the corrections and the exclusions must survive a compaction). The cost is one more model call at each threshold, and a model to choose.

## Open

The threshold (characters or real tokens, where the provider gives them) and the number of recent turns that always stay whole; the first values will be set in shadow mode and recorded here.

## Progress

- Step 1 (measure) is in: the chat shows, per reply and per conversation, how many input tokens the provider read from its cache, when the provider reports it.
- Step 2 (shadow mode) is in: [sessionState.js](../reference/src/lib/sessionState.js.md) produces `.ow/chat/<id>.state.md` at a threshold of 16,000 characters, keeping the last 6 user turns out; the user can read it from the chat header. The history sent to the model is unchanged. The model is the research assistant's if enabled, else the conversation's: the choice of a dedicated cheap model is still open.
- Step 3 (replacement) is in, as an opt-in: a checkbox in the session state card (off by default, preference `openwriter.sessionStateReplace`) sends the state instead of the messages it covers. It applies only while an anchor of the last covered message matches the conversation; otherwise the full history goes. Step 4 (promotion) is in: per item, the user can save a decision, correction or discarded alternative to Project Memory, or copy an ADR draft of a decision. Nothing is promoted automatically. Decisions and corrections of the state are also offered as memory proposals, which count only once the user accepts them.
