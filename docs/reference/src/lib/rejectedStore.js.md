# rejectedStore.js

Source: [`src/lib/rejectedStore.js`](../../../../src/lib/rejectedStore.js)

The shared instance of the store in [rejectedEdits.js](rejectedEdits.js.md), kept in the app's preferences (`openwriter.rejectedEdits`, so it survives restarts), and `rejectionKey(tab)`: the file path of a document, or `tab:<id>` if it is not saved yet.
