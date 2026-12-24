/**
 * Creates the user-facing warning for a session file that could not be read.
 * Electron is injected so the warning can be tested without starting Electron.
 */
function createSessionsWarning({ dialog, shell, t, dismiss, pendingCopy = () => null, log = () => {}, whenReady = async () => {}, currentWindow = () => undefined }) {
  async function warn({ kind, file, copy }) {
    log(`sessioni: ${kind} ${copy || file}`)
    await whenReady()
    const message = {
      damaged: t('The file with your open tabs and drafts is damaged'),
      replaced: t('Your earlier tabs and drafts could not be loaded'),
      unreadable: t('OpenWriter cannot read the file with your tabs and drafts'),
    }[kind]
    const detail = kind === 'unreadable'
      ? t('To keep what it contains, the file is not overwritten: changes to tabs and drafts are not saved until it can be read. Save your documents to files.\nFile: {file}', { file })
      : t('A copy was set aside with the text of your drafts. You can open it with a text editor:\n{file}', { file: copy })
    const options = { type: 'warning', buttons: [t('Show the file'), t('Close')], defaultId: 1, cancelId: 1, message, detail, noLink: true }
    const owner = currentWindow()
    const { response } = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options)
    if (response === 0) shell.showItemInFolder(copy || file)
    if (copy) dismiss()
  }

  async function warnPendingCopy() {
    const copy = pendingCopy()
    if (copy) await warn({ kind: 'replaced', copy })
  }

  return { warn, warnPendingCopy }
}

module.exports = { createSessionsWarning }
