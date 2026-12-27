/**
 * Il codice di versione di un testo: cambia se cambia anche un solo carattere. Serve a un agente esterno per riscrivere un documento solo se è ancora quello che ha
 * letto (vedi mcpRequests.js). Non è una protezione crittografica: due passate FNV-1a, più la lunghezza.
 */
export function documentRevision(text) {
  const value = String(text ?? '')
  let first = 0x811c9dc5
  let second = 0x01000193
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    first = Math.imul(first ^ code, 0x01000193)
    second = Math.imul(second ^ code, 0x85ebca6b)
  }
  return `${value.length.toString(36)}-${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`
}
