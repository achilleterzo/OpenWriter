const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

// Su Windows rinominare un file sopra un altro può fallire (EPERM, EBUSY, EACCES) se in quel momento un altro processo lo tiene aperto:
// antivirus, indicizzatore, sincronizzazione cloud, o il watcher di un server di sviluppo. Di solito dura un attimo.
const RETRYABLE = new Set(['EPERM', 'EBUSY', 'EACCES'])
const RETRY_DELAYS_MS = [20, 40, 80, 160, 320]

const pause = (milliseconds) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)

function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(from, to)
      return
    } catch (error) {
      if (!RETRYABLE.has(error.code) || attempt >= RETRY_DELAYS_MS.length) throw error
      pause(RETRY_DELAYS_MS[attempt])
    }
  }
}

// The name does not grow with the destination name, so any name the file system accepts can still be saved.
function temporaryPathFor(file) {
  return path.join(path.dirname(file), `.openwriter-${process.pid}-${crypto.randomBytes(12).toString('hex')}.tmp`)
}

// 'wx' never opens a file that already exists, such as one of the user's own.
function createTemporary(file, mode) {
  for (;;) {
    const temporary = temporaryPathFor(file)
    try {
      return { temporary, descriptor: fs.openSync(temporary, 'wx', mode) }
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
}

function removeTemporary(temporary) {
  // A failure here must not hide the error that made the write fail.
  try { fs.rmSync(temporary, { force: true }) } catch { /* the file stays */ }
}

// Writes and flushes through the descriptor that created the file: a read-only `mode` would forbid opening it again.
function writeTemporary(file, content, mode) {
  const { temporary, descriptor } = createTemporary(file, mode)
  try {
    try {
      fs.writeFileSync(descriptor, content)
      fs.fsyncSync(descriptor)
    } finally {
      fs.closeSync(descriptor)
    }
  } catch (error) {
    removeTemporary(temporary)
    throw error
  }
  return temporary
}

/**
 * Atomic write: the content is flushed to a unique temporary file before it replaces the destination,
 * so a sudden stop does not leave a truncated file. The destination is never written in place.
 * The temporary file is removed on failure, except when the destination stays blocked: then it holds the only
 * copy of the new content, and the error message carries its path.
 * `mode` (e.g. 0o600 for secrets): the permissions the temporary file is created with, hence those of the final file
 * (the rename keeps them); they are not narrowed after writing, when the content would already be readable.
 */
function writeFileAtomic(file, content, { mode } = {}) {
  const temporary = writeTemporary(file, content, mode)
  try {
    renameWithRetry(temporary, file)
  } catch (error) {
    if (!RETRYABLE.has(error.code)) removeTemporary(temporary)
    throw error
  }
}

module.exports = { writeFileAtomic }
