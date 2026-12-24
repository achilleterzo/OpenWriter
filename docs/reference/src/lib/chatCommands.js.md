# src/lib/chatCommands.js

Source: [`src/lib/chatCommands.js`](../../../../src/lib/chatCommands.js)

Commands of the chat box, typed with `/` at the start of the message and completed from a list above the box ([ChatComposer.jsx](../components/pages/ChatComposer.jsx.md)).

- **Namespaces**, so that commands never clash: native commands are just `/name` (`/compact`, `/ai-check`); quick actions and project actions are `/action/name`; actions of an **active** skill are `/skill/skill-name/action-name` (switched-off skills are not offered). Names come from the labels (lower case, no accents, hyphens); a duplicate inside a namespace gets a number.
- `buildCommands({ system, quickActions, skills })` returns `{ id, name, label, description, kind, prompt?, source }`.
- `kind: 'prompt'` (actions): choosing it puts the action's text in the box, to read and edit before sending; nothing is sent by itself (unlike the quick-action buttons above the box, which send at once). `kind: 'command'`: an app command, run at once, that sends nothing to the model (`/compact`). `kind: 'insert'`: puts the command itself in the box (`/ai-check`); on sending it runs the same request as the AI-likeness button of the document toolbar ([aiCheck.js](aiCheck.js.md)): the chat shows only the pill, never the text of the check, and what the user wrote after the command is only their own context, shown under the pill and passed to the model as extra context.
- `commandQuery(text)`: the text being searched when the box holds `/` followed by characters without spaces on one line (inner slashes separate the namespaces), otherwise `null`. A message that really begins with a slash is written with two (`//compact`). `filterCommands(commands, query)`: names that start with the text first, then those that contain it, so `/skill/` or `/action/` list one family. `parseInsertedCommand(text, names)` → `{ name, extra }`.

With the list open, the arrows move, Enter and Tab choose and Esc closes it; Enter does not send the message.

`/compact` updates the session state of the conversation right away, ignoring the 16,000-character threshold but still leaving out the last 6 user turns, and shows the result in the session state card ([sessionState.js](sessionState.js.md)).
