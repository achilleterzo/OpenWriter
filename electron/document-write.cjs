// @ts-check
const fs = require('node:fs')
const { writeFileAtomic } = require('./atomic-write.cjs')

/** Il codice di un errore di sistema, o '' se non ce l'ha. @param {unknown} error */
const codeOf = (error) => String(/** @type {{ code?: unknown }} */ (error)?.code ?? '')
/** @param {unknown} cause */
const backupFailure = (cause) => {
  /** @type {Error & { code: string, cause?: unknown }} */
  const failure = /** @type {Error & { code: string, cause?: unknown }} */ (Object.assign(new Error('Could not preserve the outside version; the file was not changed'), { code: '' }))
  failure.code = 'EXTERNAL_BACKUP_FAILED'
  failure.cause = cause
  return failure
}

/**
 * Scrive il Markdown di un documento dell'utente.
 * - Se il file è un collegamento simbolico si scrive sul file vero: la rinomina dell'atomica sostituirebbe il collegamento con un file normale.
 * - Se il file su disco è diverso dal testo che si sta per scrivere, prima ne passa il contenuto a `keepPrevious` (la cronologia delle versioni): una modifica fatta fuori
 *   dall'app (un altro programma, un agente) non va persa. Quando `mustKeepPrevious` è attivo, un errore nella copia ferma la scrittura e lascia intatto il file esterno.
 * - La scrittura è atomica: un arresto a metà non lascia il documento troncato.
 *
 * @param {string} file
 * @param {string} markdown
 * @param {{ keepPrevious?: ((previous: string) => void) | null, mustKeepPrevious?: boolean, expectedContent?: string }} [options]
 * @returns {string} il percorso su cui si è scritto davvero
 */
function writeDocument(file, markdown, { keepPrevious, mustKeepPrevious = false, expectedContent } = {}) {
  let target = file
  try { target = fs.realpathSync(file) } catch { /* il file non c'è ancora */ }
  let required = mustKeepPrevious
  if (keepPrevious || mustKeepPrevious) {
    try {
      const onDisk = fs.readFileSync(target, 'utf8')
      const outside = mustKeepPrevious || (typeof expectedContent === 'string' && onDisk !== expectedContent && onDisk !== markdown)
      required = outside
      if (onDisk !== markdown && (keepPrevious || outside)) {
        const savePrevious = keepPrevious
        if (!savePrevious && outside) throw backupFailure(null)
        if (savePrevious) try { savePrevious(onDisk) } catch (error) {
          if (required) {
            throw backupFailure(error)
          }
          console.error('Versione precedente non salvata:', error)
        }
      }
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') {
        if (required && codeOf(error) !== 'EXTERNAL_BACKUP_FAILED') {
          throw backupFailure(error)
        }
        if (codeOf(error) !== 'EXTERNAL_BACKUP_FAILED') console.error('Versione precedente non salvata:', error)
        else throw error
      }
    }
  }
  writeFileAtomic(target, markdown)
  return target
}

/**
 * Il file è cambiato sul disco dopo l'ultima lettura o scrittura dell'app? → il testo che c'è sul disco se sì (e non coincide nemmeno con ciò che si sta per scrivere),
 * altrimenti null. `expected` è il contenuto che l'app crede sia sul disco. Senza file, o senza una base (`expected` non è un testo), non c'è nulla da confrontare.
 *
 * @param {string} file
 * @param {unknown} expected
 * @param {string} markdown
 * @returns {string | null}
 */
function diskConflict(file, expected, markdown) {
  if (typeof expected !== 'string') return null
  let onDisk
  try { onDisk = fs.readFileSync(file, 'utf8') } catch (error) { if (codeOf(error) === 'ENOENT') return null; throw error }
  return onDisk !== expected && onDisk !== markdown ? onDisk : null
}

module.exports = { writeDocument, diskConflict }
