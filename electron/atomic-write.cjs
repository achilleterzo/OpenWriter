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
  // Su Windows fsync richiede un handle di lettura e scrittura; qui non viene scritto altro.
  const descriptor = fs.openSync(file, 'r+')
  try {
    fs.fsyncSync(descriptor)
  } finally {
    fs.closeSync(descriptor)
  }
}

/**
 * Scrittura atomica: il contenuto viene forzato su un file temporaneo univoco
 * prima di sostituire la destinazione, così un arresto improvviso non lascia
 * un file troncato. Se la sostituzione resta bloccata, l'errore viene segnalato
 * e il temporaneo già forzato resta disponibile per il recupero; scrivere sul
 * file direttamente romperebbe la garanzia di atomicità.
 * `mode` (es. 0o600 per i segreti): i permessi con cui nasce il file temporaneo, quindi anche quelli del file finale (la rinomina li conserva);
 * non si restringono dopo la scrittura, quando il contenuto sarebbe già leggibile.
 */
function writeFileAtomic(file, content, { mode } = {}) {
  const temporary = writeTemporary(file, content, mode)
  // La rinomina non è durevole finché il temporaneo non raggiunge il dispositivo
  // di archiviazione. Se il flush fallisce, il temporaneo resta recuperabile.
  flushFile(temporary)
  renameWithRetry(temporary, file)
}

module.exports = { writeFileAtomic }
