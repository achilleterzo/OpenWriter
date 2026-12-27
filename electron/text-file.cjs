const path = require('node:path')
const fs = require('node:fs')
const { writeFileAtomic } = require('./atomic-write.cjs')
const { preserveBeforeReplace, readPrevious, backupFailure } = require('./preserve-before-replace.cjs')
const { decodeBytes, encodeString } = require('./text-encoding.cjs')

/**
 * File di testo qualsiasi (codice, configurazioni, registri, dati…) per il lettore testuale: si leggono e si salvano senza interpretarli, e senza cambiarli oltre
 * a ciò che l'utente modifica. Dell'originale si ricordano e si rimettono al salvataggio il tipo di a capo (LF o CRLF), la codifica (vedi text-encoding.cjs) e la firma BOM: il campo di testo
 * lavora sempre con LF, e senza questo ogni salvataggio convertirebbe un file di Windows.
 *
 *   decodeText(buffer)                → { text, eol: 'lf' | 'crlf', bom, encoding }, oppure un errore con `code`: 'NOT_TEXT' (binario, o UTF-8 rovinato)
 *   encodeText(text, { eol, bom, encoding }) → Buffer
 *   readTextFile(file, { limit })     → { filePath, content, eol, bom, encoding, size }; errore con `code` 'TEXT_TOO_LARGE' oltre `limit` byte
 *   writeTextFile(file, text, opts)   scrittura atomica
 *   isBinaryName(name)                → true per le estensioni note di file non testuali (l'albero non li offre come apribili)
 *   newTextFileName(name, { reserved }) → il nome di un nuovo file di testo creato dall'utente (.txt se manca l'estensione); errore con `code` 'INVALID_NAME' o 'BINARY_TYPE'
 */
const TEXT_LIMIT = 1024 * 1024

const BINARY_EXTENSIONS = new Set([
  // archivi e pacchetti
  '.zip', '.7z', '.rar', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.zst', '.iso', '.dmg', '.pkg', '.deb', '.rpm', '.msi', '.cab', '.jar', '.war', '.apk', '.ipa', '.whl', '.nupkg',
  // eseguibili e librerie
  '.exe', '.dll', '.so', '.dylib', '.bin', '.o', '.obj', '.a', '.lib', '.class', '.pyc', '.pyo', '.wasm', '.node', '.sys', '.drv',
  // audio, video
  '.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.wma', '.mid', '.midi', '.mp4', '.mkv', '.avi', '.mov', '.wmv', '.webm', '.flv', '.m4v',
  // immagini e grafica (le immagini note si aprono nel visore: queste no)
  '.psd', '.ai', '.sketch', '.fig', '.xcf', '.tif', '.tiff', '.raw', '.cr2', '.nef', '.heic', '.heif',
  // documenti e archivi di dati binari
  '.doc', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp', '.epub', '.mobi', '.db', '.sqlite', '.sqlite3', '.mdb', '.accdb', '.dat', '.pak',
  // caratteri
  '.ttf', '.otf', '.woff', '.woff2', '.eot',
])

const isBinaryName = (name) => BINARY_EXTENSIONS.has(path.extname(String(name || '')).toLowerCase())

// Il nome di un nuovo file di testo creato dal file manager: senza estensione diventa .txt; l'estensione è libera (.log, .json, .yml…) purché non sia di un file
// binario né di un tipo che l'app tratta a parte (`reserved`: immagini, DOCX, PDF). Un nome che comincia con un punto resterebbe nascosto nell'albero: si rifiuta.
function newTextFileName(name, { reserved = [] } = {}) {
  const clean = String(name || '').trim()
  if (!clean || clean.startsWith('.') || clean.endsWith('.') || /[\\/:*?"<>|]/.test(clean)) throw Object.assign(new Error('Invalid name'), { code: 'INVALID_NAME' })
  const extension = path.extname(clean).toLowerCase()
  if (!extension) return `${clean}.txt`
  if (isBinaryName(clean) || reserved.includes(extension)) throw Object.assign(new Error('This kind of file cannot be created as text'), { code: 'BINARY_TYPE' })
  return clean
}

function notText() {
  const error = new Error('This file does not look like text (it is binary or damaged)')
  error.code = 'NOT_TEXT'
  return error
}

function decodeText(buffer) {
  const decoded = decodeBytes(buffer)
  // Un file con byte rovinati qui non si apre: salvandolo andrebbero persi.
  if (!decoded || decoded.lossy) throw notText()
  const { text, bom, encoding } = decoded
  const crlf = (text.match(/\r\n/g) || []).length
  const lf = (text.match(/(?<!\r)\n/g) || []).length
  const eol = crlf > lf ? 'crlf' : 'lf'
  // Con più di un tipo di a capo si normalizza a quello prevalente: il campo di testo ne ha uno solo.
  return { text: text.replace(/\r\n/g, '\n'), eol, bom, encoding }
}

function encodeText(text, { eol = 'lf', bom = false, encoding = 'utf8' } = {}) {
  return encodeString(eol === 'crlf' ? String(text).replace(/\n/g, '\r\n') : String(text), encoding, bom)
}

async function readTextFile(filePath, { limit = TEXT_LIMIT } = {}) {
  const stats = await fs.promises.stat(filePath)
  if (!stats.isFile()) throw new Error('Not a file')
  if (stats.size > limit) {
    const error = new Error(`This file is too large to open here (${(stats.size / 1048576).toFixed(1)} MB, the limit is ${(limit / 1048576).toFixed(0)} MB)`)
    error.code = 'TEXT_TOO_LARGE'
    throw error
  }
  const { text, eol, bom, encoding } = decodeText(await fs.promises.readFile(filePath))
  return { filePath, content: text, eol, bom, encoding, size: stats.size }
}

function writeTextFile(filePath, text, { keepPrevious = null, expectedText, forceKeepPrevious = false, ...options } = {}) {
  // La sostituzione atomica crea un file nuovo: i permessi del vecchio (un script eseguibile) si ripassano al nuovo, altrimenti si perderebbero.
  filePath = readPrevious(() => fs.realpathSync(filePath)) ?? filePath
  const mode = readPrevious(() => fs.statSync(filePath).mode & 0o777) ?? undefined
  const encoded = encodeText(text, options)
  if (keepPrevious || forceKeepPrevious) {
    const original = readPrevious(() => fs.readFileSync(filePath))
    if (original && !original.equals(encoded)) {
      let previous
      try { previous = decodeText(original).text } catch (error) { throw backupFailure(error) }
      preserveBeforeReplace({
        previous,
        next: String(text),
        expected: expectedText,
        force: forceKeepPrevious,
        keep: keepPrevious,
      })
    }
  }
  writeFileAtomic(filePath, encoded, mode === undefined ? undefined : { mode })
  if (mode !== undefined) fs.chmodSync(filePath, mode)
}

module.exports = { TEXT_LIMIT, BINARY_EXTENSIONS, isBinaryName, newTextFileName, decodeText, encodeText, readTextFile, writeTextFile }
