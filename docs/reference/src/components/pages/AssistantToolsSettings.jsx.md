# AssistantToolsSettings.jsx

Source: [`src/components/AssistantToolsSettings.jsx`](../../../../../src/components/AssistantToolsSettings.jsx)

Settings screen section **Tools** ([SettingsScreen.jsx](SettingsScreen.jsx.md)): what the assistant can do and how far it goes by itself. These are the general values; each project can choose differently in its own settings ([ProjectSettings.jsx](ProjectSettings.jsx.md)). It used to be the "Assistant tools" fieldset of the AI page ([AiProviderSettings.jsx](AiProviderSettings.jsx.md)), moved out because that page had grown too long; it reads and saves the same AI settings (`ai.getSettings` / `ai.saveSettings`).

One component for three sections of the settings, chosen by `view`, which save in the same AI settings: `tools` (the tool switches), `permissions` (Web isolation, Edits and steps) and `advanced` (notifications). The first two groups and the switches are built from the pieces shared with the tabs of a project ([AssistantToolsFields.jsx](AssistantToolsFields.jsx.md)):

- **Tools**: one switch per tool group, rendered from `toolOptions` ([toolOptions.js](../../lib/toolOptions.js.md)) — project files, creating files and folders, memory, notes in the document, editing the open document, questions with choices, images and screenshots, web browsing — with the note that small models may use them less reliably; when images are on but the chosen model cannot read them (`ai.getCapabilities`), a warning says that the image and screenshot tools stay off.
- **Web isolation**: "Browse in a separate session" (`openwriter.webIsolation`, `on`/`off`, on by default; [webIsolation.js](../../lib/webIsolation.js.md)): the tabs the agents open use a separate session in memory, without the user's cookies, sign-ins and saved passwords. Below it, how many pages and domains external agents may look at in the user's tab without asking ([agentTabAccess.js](../../lib/agentTabAccess.js.md)), and "Manage…", which opens them in a window of their own ([AgentTabAccessDialog.jsx](AgentTabAccessDialog.jsx.md)).
- **Edits and steps**: "Approve the assistant's edits for me" (`openwriter.autoApprove`), the reasoning of the steps that follow a tool result (`toolReasoning`), the tool-chain limit (`maxToolSteps`) and the automatic continuation after a countdown (`autoContinue`, `autoContinueSeconds`).

When the assistant is off, a note says that the choices apply once it is turned on in the AI section.
