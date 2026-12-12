# AssistantToolsFields.jsx

Source: [`src/components/AssistantToolsFields.jsx`](../../../../../src/components/AssistantToolsFields.jsx)

The pieces shared by the two Tools tabs, the general one ([AssistantToolsSettings.jsx](AssistantToolsSettings.jsx.md)) and the one of a project ([ProjectSettings.jsx](ProjectSettings.jsx.md)), so that they show the same groups with the same texts; each tab only decides where the values come from and where they go.

- `FieldGroup({ legend, help, children })`: a bordered group with its title, an optional line of explanation, and its entries separated by a line.
- `SwitchRow({ checked, onChange, label, help })`: a switch with its label and explanation.
- `ToolSwitches({ isOn, onChange })`: one switch per tool group, from `toolOptions` ([toolOptions.js](../../lib/toolOptions.js.md)); `isOn(key)` gives the state shown, `onChange(key, value)` changes it.
- `WebIsolationFields({ checked, onChange, label, help, inProject })`: the Web isolation switch and, below it, how many pages and domains external agents may look at in the user's tab without asking ([agentTabAccess.js](../../lib/agentTabAccess.js.md)), with "Manage…" opening [AgentTabAccessDialog.jsx](AgentTabAccessDialog.jsx.md). The permissions are the same for every project, and in a project the text says so (`inProject`).
- `rowClass`, `selectClass`: the classes of a row and of a select in these groups.
