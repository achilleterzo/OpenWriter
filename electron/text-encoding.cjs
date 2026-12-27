/**
 * Che codifica ha un file di testo, e come rimetterla salvando. Oltre a UTF-8 si riconoscono UTF-16 (con la firma BOM, o senza quando il testo è latino: un byte
 * nullo ogni due) e Windows-1252, la codifica dei vecchi file di Windows in Europa occidentale. Un file che non è nessuna di queste è binario.
 *
 *   decodeBytes(buffer)                  → { text, encoding, bom, lossy? } o null se è binario. `encoding`: 'utf8' | 'utf16le' | 'utf16be' | 'windows-1252';
 *                                          `lossy`: UTF-8 rovinato in qualche punto (si legge, ma salvandolo quei byte andrebbero persi)
 *   encodeString(text, encoding, bom)    → Buffer; errore con `code` 'UNENCODABLE' se la codifica non ha tutti i caratteri del testo
 */
const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf])

// Windows-1252 è Latin-1 tranne che da 0x80 a 0x9F. La tabella è qui perché il TextDecoder di alcune versioni di Node lo legge come Latin-1.
const HIGH = '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178'
const UNDEFINED_BYTES = new Set([0x81, 0x8d, 0x8f, 0x90, 0x9d])

// UTF-16 senza firma: nel testo latino un byte su due è nullo, quasi solo dalla stessa parte.
function guessUtf16(bytes) {
  const length = Math.min(bytes.length, 8000) & ~1
  if (bytes.length % 2 || length < 4) return null
  let even = 0
  let odd = 0
  for (let index = 0; index < length; index += 2) {
    if (bytes[index] === 0) even += 1
    if (bytes[index + 1] === 0) odd += 1
  }
  const pairs = length / 2
  if (odd > pairs * 0.3 && even < pairs * 0.05) return 'utf16le'
  if (even > pairs * 0.3 && odd < pairs * 0.05) return 'utf16be'
  return null
}

function fromUtf16(bytes, encoding, bom) {
  if (bytes.length % 2) return null
  const little = encoding === 'utf16le' ? bytes : Buffer.from(bytes).swap16()
  const text = little.toString('utf16le')
  // Un testo non ha caratteri di controllo (salvo tabulazioni, a capo, salto pagina ed ESC): con quelli è un file binario di numeri piccoli, che ha gli stessi zeri.
  return /[\x00-\x08\x0b\x0e-\x1a\x1c-\x1f]/.test(text) ? null : { text, encoding, bom }
}

function decodeBytes(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return fromUtf16(buffer.subarray(2), 'utf16le', true)
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return fromUtf16(buffer.subarray(2), 'utf16be', true)
  const bom = buffer.subarray(0, 3).equals(UTF8_BOM)
  const bytes = bom ? buffer.subarray(3) : buffer
  if (bytes.includes(0)) {
    const encoding = bom ? null : guessUtf16(bytes)
    return encoding ? fromUtf16(bytes, encoding, false) : null
  }
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), encoding: 'utf8', bom } } catch { /* non è UTF-8 */ }

  // Un testo UTF-8 con pochi byte rovinati non va letto come Windows-1252: tutte le sue accentate diventerebbero due caratteri sbagliati.
  const loose = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  let broken = 0
  let sound = 0
  for (const char of loose) { if (char === '\ufffd') broken += 1; else if (char.charCodeAt(0) > 127) sound += 1 }
  if (bom || sound > broken) return { text: loose, encoding: 'utf8', bom, lossy: true }

  // Caratteri di controllo (salvo tabulazioni, a capo, salto pagina ed ESC) o byte che Windows-1252 non ha: è un file binario.
  let controls = 0
  for (const byte of bytes) {
    if (UNDEFINED_BYTES.has(byte)) return null
    if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 12 && byte !== 13 && byte !== 27) controls += 1
  }
  if (controls > bytes.length / 100) return null
  return { text: bytes.toString('latin1').replace(/[\x80-\x9f]/g, (char) => HIGH[char.charCodeAt(0) - 0x80]), encoding: 'windows-1252', bom: false }
}

function encodeString(text, encoding = 'utf8', bom = false) {
  const value = String(text)
  if (encoding === 'utf16le' || encoding === 'utf16be') {
    const body = Buffer.from(bom ? `\ufeff${value}` : value, 'utf16le')
    return encoding === 'utf16be' ? body.swap16() : body
  }
  if (encoding === 'windows-1252') {
    const bytes = Buffer.alloc(value.length)
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index)
      const high = HIGH.indexOf(value[index])
      if (high !== -1) bytes[index] = 0x80 + high
      else if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) bytes[index] = code
      else throw Object.assign(new Error('The text has characters that Windows-1252 cannot hold'), { code: 'UNENCODABLE' })
    }
    return bytes
  }
  const body = Buffer.from(value, 'utf8')
  return bom ? Buffer.concat([UTF8_BOM, body]) : body
}

module.exports = { decodeBytes, encodeString }
