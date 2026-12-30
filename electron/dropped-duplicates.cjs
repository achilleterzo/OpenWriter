const crypto = require('node:crypto')

/**
 * In un solo trascinamento lo stesso contenuto con lo stesso nome è un doppione (il sistema o il browser di partenza l'ha consegnato due volte), non un secondo
 * file da salvare come "nome (1)". `createDuplicateCheck()` vale per una richiesta: la funzione che restituisce dice se la coppia è già passata.
 */
function createDuplicateCheck() {
  const seen = new Set()
  return (name, buffer) => {
    const key = `${String(name).toLowerCase()}\0${crypto.createHash('sha256').update(buffer).digest('hex')}`
    if (seen.has(key)) return true
    seen.add(key)
    return false
  }
}

module.exports = { createDuplicateCheck }
