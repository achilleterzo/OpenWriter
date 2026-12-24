const fs = require('node:fs')
const { isUtf8 } = require('node:buffer')
const path = require('node:path')
const { writeFileAtomic } = require('./atomic-write.cjs')

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isString = (value) => typeof value === 'string'
const isTab = (tab) => isRecord(tab) && isString(tab.id)
const optionalList = (value, valid) => value === undefined || (Array.isArray(value) && value.every(valid))

function isDocumentTab(tab) {
  return isTab(tab)
    && (tab.markdown === undefined || isString(tab.markdown))
    && (tab.sourcePath == null || isString(tab.sourcePath))
    && (tab.title === undefined || isString(tab.title))
}

function isTextTab(tab) {
  return isTab(tab) && isString(tab.path) && (tab.draft === undefined || isString(tab.draft))
}

// Older sessions may omit optional collections. Validate them before restoring any window.
function canRestore(session) {
  return isRecord(session)
    && Array.isArray(session.tabs)
    && session.tabs.every(isDocumentTab)
    && optionalList(session.texts, isTextTab)
    && optionalList(session.browser, isTab)
    && optionalList(session.expanded, isString)
    && (session.chatContext == null || (isRecord(session.chatContext) && optionalList(session.chatContext.pinnedIds, isString)))
}

/** Preserve the original sessions file before replacing data that could not be restored. */
function createSessionsStore({ file, onProblem = () => {}, io = fs }) {
  // Damage detected during shutdown may need to be reported at the next startup.
  const noticeFile = `${file}.notice`
  // A later save must preserve any session that failed to load.
  const unseen = new Set()
  let reportedUnreadable = false

  function copyPath() {
    const { dir, name, ext } = path.parse(file)
    const stem = path.join(dir, `${name}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`)
    let candidate = `${stem}${ext}`
    for (let number = 2; io.existsSync(candidate); number += 1) candidate = `${stem}-${number}${ext}`
    return candidate
  }

  function report(kind, copy) {
    try { io.writeFileSync(noticeFile, copy) } catch { /* The current warning can still be displayed. */ }
    onProblem({ kind, copy })
  }

  function unreadable(error) {
    if (!reportedUnreadable) onProblem({ kind: 'unreadable', file })
    reportedUnreadable = true
    return error
  }

  // Propagate I/O failures so that a save cannot overwrite an unreadable file.
  function readAll() {
    let bytes
    try {
      bytes = io.readFileSync(file)
    } catch (error) {
      if (error.code === 'ENOENT') return {}
      throw unreadable(error)
    }
    if (isUtf8(bytes)) {
      try {
        const sessions = JSON.parse(bytes.toString('utf8'))
        if (isRecord(sessions) && Object.values(sessions).every(canRestore)) return sessions
      } catch { /* Preserve malformed JSON below. */ }
    }
    const copy = copyPath()
    try {
      io.renameSync(file, copy)
    } catch {
      try { io.copyFileSync(file, copy) } catch (error) { throw unreadable(error) }
      // Remove the damaged original only after copying it to avoid repeated recovery.
      try { io.rmSync(file, { force: true }) } catch { /* The next save will replace it. */ }
    }
    report('damaged', copy)
    return {}
  }

  function load(key) {
    try {
      return readAll()[key] || null
    } catch {
      unseen.add(key)
      return null
    }
  }

  function save(key, session) {
    const sessions = readAll()
    if (unseen.has(key) && sessions[key]) {
      const copy = copyPath()
      io.copyFileSync(file, copy)
      report('replaced', copy)
    }
    unseen.delete(key)
    sessions[key] = session
    io.mkdirSync(path.dirname(file), { recursive: true })
    // An interrupted write must never truncate the drafts of other projects.
    writeFileAtomic(file, JSON.stringify(sessions))
  }

  // Moving a project requires updating paths across all sessions.
  function update(change) {
    let sessions
    try { sessions = readAll() } catch { return }
    if (Object.keys(sessions).length) writeFileAtomic(file, JSON.stringify(change(sessions), null, 2))
  }

  function pendingCopy() {
    try {
      const copy = io.readFileSync(noticeFile, 'utf8')
      const { dir, name, ext } = path.parse(file)
      const base = path.basename(copy)
      if (copy !== path.join(dir, base) || !base.startsWith(`${name}.damaged-`) || !base.endsWith(ext)) return null
      const stamp = base.slice(name.length + '.damaged-'.length, base.length - ext.length)
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(?:-[1-9]\d*)?$/.test(stamp)) return null
      return io.lstatSync(copy).isFile() ? copy : null
    } catch { return null }
  }

  function dismiss(copy) {
    if (!copy || pendingCopy() !== copy) return
    try { io.rmSync(noticeFile, { force: true }) } catch { /* Retry at the next startup. */ }
  }

  return { load, save, update, pendingCopy, dismiss }
}

module.exports = { createSessionsStore }
