# droppedFiles.js

Source: [`src/lib/droppedFiles.js`](../../../../src/lib/droppedFiles.js)

`droppedFiles(dataTransfer)`: the files of a drop, from `files` plus the entries of `items` whose name is not there (a folder). The two lists describe the same files, and for an image dragged from another program their dates can differ, so they are matched by name.
