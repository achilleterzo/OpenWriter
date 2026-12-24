const path = require('node:path')

/**
 * File temporanei dell'assistente: si riconoscono dal nome, che comincia con `temp~` (per esempio `temp~bozza.md`).
 * L'assistente li marca da sé quando crea qualcosa di passaggio (un'esportazione di prova, una bozza di lavoro) e può eliminarli senza
 * chiedere conferma all'utente. Valgono solo i FILE: una cartella, anche se si chiama `temp~…`, passa sempre dalla conferma.
 * L'eliminazione manda comunque nel cestino, quindi si recupera.
 */
const TEMP_PREFIX = 'temp~'

const isTempName = (name) => {
  const value = String(name || '')
  return value.length > TEMP_PREFIX.length && value.startsWith(TEMP_PREFIX)
}

const isTempFile = (filePath) => isTempName(path.basename(String(filePath || '')))

module.exports = { TEMP_PREFIX, isTempName, isTempFile }
