/**
 * L'accesso HTTP (Basic e Digest) delle pagine del browser interno: quando un sito lo chiede, si usa quello salvato o si domanda all'utente.
 * La password scritta dall'utente arriva qui e va alla pagina; quella salvata (vedi browser-passwords.cjs) non torna mai all'interfaccia.
 *
 * Si salva solo dopo che il sito l'ha accettata: alla fine del caricamento, o dopo `saveDelay` se nessuno la richiede di nuovo.
 * Un'altra richiesta per lo stesso sito e area vuol dire che era sbagliata: non si salva e si richiede.
 */
const crypto = require('node:crypto')
const { originOf } = require('./browser-passwords.cjs')

const SCHEMES = new Set(['basic', 'digest'])
const SAVE_DELAY_MS = 5000

/** `ask(contents, request)` mostra la richiesta e dice se qualcuno l'ha ricevuta; `dismiss(contents, requestId)` la ritira. */
function createBrowserAuth({ store, ask, dismiss = () => {}, saveDelay = SAVE_DELAY_MS }) {
  const pending = new Map() // chiave (pagina, sito, area) → { id, contents, callbacks, origin, realm, saveable }
  const tried = new Set() // pagina, indirizzo e area a cui si è già risposto con la password salvata
  const answered = new Set() // chiavi a cui ha risposto l'utente: se richiedono ancora, la risposta non andava bene
  const unsaved = new Map() // chiave → { contents, entry, timer }: in attesa di sapere se il sito la accetta

  const keyOf = (contents, origin, realm) => `${contents.id}\n${origin}\n${realm}`
  function commit(key) {
    const waiting = unsaved.get(key)
    if (!waiting) return
    unsaved.delete(key)
    clearTimeout(waiting.timer)
    try { store.save(waiting.entry) } catch (error) { console.error('Accesso HTTP non salvato:', error.message) }
  }
  function discard(key) {
    clearTimeout(unsaved.get(key)?.timer)
    unsaved.delete(key)
  }
  const finish = (request, username, password) => {
    for (const callback of request.callbacks) {
      if (username === undefined) callback()
      else callback(username, password)
    }
  }

  return {
    /** → true se la richiesta è presa in carico (il chiamante fa `preventDefault`); proxy e altri schemi restano a Chromium. */
    handles: (authInfo) => !authInfo.isProxy && SCHEMES.has(String(authInfo.scheme).toLowerCase()),

    challenge(contents, address, authInfo, callback, { isolated = false } = {}) {
      const origin = new URL(address).origin
      const realm = String(authInfo.realm || '')
      const key = keyOf(contents, origin, realm)
      // Le schede isolate degli agenti non usano né salvano le password dell'utente.
      const saveable = !isolated && store.available() && originOf(origin) === origin
      const saved = saveable ? store.findHttp(origin, realm) : null
      const attempt = `${contents.id}\n${address}\n${realm}`
      if (saved && !tried.has(attempt) && !answered.has(key)) {
        tried.add(attempt)
        callback(saved.username, saved.password)
        return
      }
      const open = pending.get(key)
      if (open) { open.callbacks.push(callback); return }
      discard(key)
      const request = { id: crypto.randomUUID(), contents, callbacks: [callback], origin, realm, saveable }
      pending.set(key, request)
      const delivered = ask(contents, { requestId: request.id, origin, realm, saveable, secure: originOf(origin) === origin, username: saved?.username || '', retry: answered.has(key) || tried.has(attempt) })
      if (!delivered) { pending.delete(key); finish(request) }
    },

    /** La risposta dell'utente: `{ username, password, save }`, o null per rinunciare. `owns(contents)`: la richiesta è di quella finestra. */
    respond(requestId, answer, owns = () => true) {
      const found = [...pending].find(([, request]) => request.id === requestId)
      if (!found || !owns(found[1].contents)) return
      const [key, request] = found
      pending.delete(key)
      if (!answer) return finish(request)
      const username = String(answer.username || '')
      const password = String(answer.password || '')
      answered.add(key)
      if (answer.save && request.saveable && password) {
        unsaved.set(key, { contents: request.contents, entry: { origin: request.origin, realm: request.realm, username, password }, timer: setTimeout(() => commit(key), saveDelay) })
      }
      finish(request, username, password)
    },

    /** Il caricamento è finito senza altre richieste: le password in attesa erano buone. */
    settled(contents) {
      const mine = `${contents.id}\n`
      for (const key of [...unsaved.keys()]) if (key.startsWith(mine) && !pending.has(key)) commit(key)
      for (const set of [tried, answered]) for (const key of set) if (key.startsWith(mine)) set.delete(key)
    },

    /** La pagina è stata chiusa. */
    closed(contents) {
      const mine = `${contents.id}\n`
      for (const [key, request] of [...pending]) {
        if (!key.startsWith(mine)) continue
        pending.delete(key)
        dismiss(request.contents, request.id)
        finish(request)
      }
      for (const key of [...unsaved.keys()]) if (key.startsWith(mine)) commit(key)
      for (const set of [tried, answered]) for (const key of set) if (key.startsWith(mine)) set.delete(key)
    },
  }
}

module.exports = { createBrowserAuth }
