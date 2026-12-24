// @ts-check
const fs = require('node:fs')
const { writeFileAtomic } = require('./atomic-write.cjs')

/** Il codice di un errore di sistema, o '' se non ce l'ha. @param {unknown} error */
const codeOf = (error) => String(/** @type {{ code?: unknown }} */ (error)?.code ?? '')

/**
 * Scrive il Markdown di un documento dell'utente.
 * - Se il file è un collegamento simbolico si scrive sul file vero: la rinomina dell'atomica sostituirebbe il collegamento con un file normale.
 * - Se il file su disco è diverso dal testo che si sta per scrivere, prima ne passa il contenuto a `keepPrevious` (la cronologia delle versioni): una modifica fatta fuori
 *   dall'app (un altro programma, un agente) non va persa. `keepPrevious` può non fare nulla (es. se coincide già con l'ultima versione) e non deve far fallire il salvataggio.
 * - La scrittura è atomica: un arresto a metà non lascia il documento troncato.
 *
 * @param {string} file
 * @param {string} markdown
 * @param {{ keepPrevious?: ((previous: string) => void) | null }} [options]
 * @returns {string} il percorso su cui si è scritto davvero
 */
function writeDocument(file, markdown, { keepPrevious } = {}) {
  let target = file
  try { target = fs.realpathSync(file) } catch { /* il file non c'è ancora */ }
  if (keepPrevious) {
    try {
      const onDisk = fs.readFileSync(target, 'utf8')
      if (onDisk !== markdown) keepPrevious(onDisk)
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') console.error('Versione precedente non salvata:', error)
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
