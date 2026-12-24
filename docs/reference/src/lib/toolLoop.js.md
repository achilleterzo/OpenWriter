# toolLoop.js

Source: [`src/lib/toolLoop.js`](../../../../src/lib/toolLoop.js)

`resolveToolLoop(general, project)` gives the reasoning after a tool result, the step limit and the automatic continuation that hold in a project: the choice in its `.ow/project.json` if any, otherwise the general AI setting. `toolLoopChoice(general, key, value)` gives what to save: choosing the general value again clears the project's choice. Used by the chat and by the Permissions tab of the project settings.
