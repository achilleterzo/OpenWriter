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

function temporaryPathFor(file) {
  const directory = path.dirname(file)
  const name = path.basename(file)
  return path.join(directory, `.${name}.${process.pid}-${crypto.randomBytes(12).toString('hex')}.tmp`)
}

function writeTemporary(file, content, mode) {
  for (;;) {
    const temporary = temporaryPathFor(file)
    try {
      fs.writeFileSync(temporary, content, { mode, flag: 'wx' })
      return temporary
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
}

function flushFile(file) {
  // Windows requires a read/write handle for fsync; no data is written here.
  const descriptor = fs.openSync(file, 'r+')
  try {
    fs.fsyncSync(descriptor)
  } finally {
    fs.closeSync(descriptor)
  }
}

/**
 * Atomic write: the content is flushed to a unique temporary file before it
 * replaces the destination, so a crash does not leave a truncated file.
 * If replacement remains blocked, the error is reported and the flushed
 * temporary file is kept for recovery; writing in place would break the
 * atomicity guarantee.
 * `mode` (es. 0o600 per i segreti): i permessi con cui nasce il file temporaneo, quindi anche quelli del file finale (la rinomina li conserva);
 * non si restringono dopo la scrittura, quando il contenuto sarebbe già leggibile.
 */
function writeFileAtomic(file, content, { mode } = {}) {
  const temporary = writeTemporary(file, content, mode)
  // The rename is not durable unless the temporary file reaches the storage
  // device first. Keep it if flushing fails so the new content is recoverable.
  flushFile(temporary)
  renameWithRetry(temporary, file)
}

module.exports = { writeFileAtomic }
