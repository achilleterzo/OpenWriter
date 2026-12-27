const { writeDocument, diskConflict } = require('./document-write.cjs')
const { writeTextFile } = require('./text-file.cjs')
const { backupFailure } = require('./preserve-before-replace.cjs')

// Electron does not forward custom error codes across the IPC boundary.
function withBackupWarning(action) {
  try { return action() } catch (error) {
    if (error?.code === 'EXTERNAL_BACKUP_FAILED') return { backupFailed: true }
    throw error
  }
}

function preserveOutside(history, file, content) {
  try { history.addVersion(file, content, { required: true }) } catch (error) {
    throw backupFailure(error)
  }
}

function preserveReload(history, document, options) {
  if (!options || options.heldElsewhere || document.format !== 'markdown' || document.content === options.expectedContent) return document
  return withBackupWarning(() => {
    preserveOutside(history, document.filePath, document.content)
    return document
  })
}

function saveMarkdown(history, file, markdown, { saveAs, expectedContent, returnContent }) {
  return withBackupWarning(() => {
    if (!saveAs) {
      const outside = diskConflict(file, expectedContent, markdown)
      if (outside !== null) {
        preserveOutside(history, file, outside)
        return { conflict: true, content: outside }
      }
    }
    let auto = false
    try { auto = history.autoVersionsEnabled(file) } catch (error) {
      console.error('Automatic version settings could not be read:', error)
    }
    writeDocument(file, markdown, {
      expectedContent: saveAs ? undefined : expectedContent,
      keepWhenNotExternal: auto,
      keepPrevious: (previous, external) => history.addVersion(file, previous, { required: external, auto: !external }),
    })
    if (auto) {
      try { history.addVersion(file, markdown, { auto: true }) } catch (error) {
        console.error('Automatic version was not saved:', error)
      }
    }
    return returnContent ? { path: file, content: markdown } : file
  })
}

function saveText(history, file, text, { eol, bom, encoding, expectedText, saveAs }) {
  return withBackupWarning(() => {
    writeTextFile(file, String(text ?? ''), {
      eol: eol === 'crlf' ? 'crlf' : 'lf',
      bom: Boolean(bom),
      encoding,
      expectedText,
      keepPrevious: (previous) => history.addVersion(file, previous, { required: true }),
      forceKeepPrevious: Boolean(saveAs),
    })
    return file
  })
}

module.exports = { saveMarkdown, saveText, preserveReload }
