# BrowserAuthDialog.jsx

Source: [`src/components/BrowserAuthDialog.jsx`](../../../../../src/components/BrowserAuthDialog.jsx)

The dialog a site of the internal browser opens when it asks for an HTTP sign-in ([browser-auth.cjs](../../../electron/browser-auth.cjs.md)): site, realm, user name, password and "Save for this site" (absent when the password cannot be saved, with a warning on an unencrypted connection). It is mounted once in the application and shows one request at a time; Esc or "Cancel" gives up.
