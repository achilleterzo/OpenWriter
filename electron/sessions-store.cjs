const fs = require('node:fs')
const path = require('node:path')
const { writeFileAtomic } = require('./atomic-write.cjs')

/**
 * Il file delle sessioni (schede aperte e bozze) di tutti i progetti. Regola: un contenuto che non si è riusciti a leggere non si sovrascrive mai.
 * Un file rovinato viene messo da parte (`sessions.damaged-<data>.json`) prima di ripartire; se non si riesce, i salvataggi falliscono e il file resta com'è.
 * `onProblem` riceve `{ kind: 'damaged' | 'replaced', copy }` o `{ kind: 'unreadable', file }` (una sola volta), per avvisare la persona.
 */
function createSessionsStore({ file, onProblem = () => {}, io = fs }) {
  // Resta finché la persona non ha letto l'avviso: un salvataggio alla chiusura può accorgersi del danno quando non c'è più tempo di mostrarlo.
  const noticeFile = `${file}.notice`
  // Sessioni che al caricamento non si sono potute leggere: chi le salva dopo non le ha mai viste.
  const unseen = new Set()
  let reportedUnreadable = false

  function copyPath() {
    const { dir, name, ext } = path.parse(file)
    const stem = path.join(dir, `${name}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`)
    let candidate = `${stem}${ext}`
    for (let number = 2; io.existsSync(candidate); number += 1) candidate = `${stem}-${number}${ext}`
    return candidate
  }

  function report(kind, copy) {
    try { io.writeFileSync(noticeFile, copy) } catch { /* l'avviso si mostra comunque adesso */ }
    onProblem({ kind, copy })
  }

  function unreadable(error) {
    if (!reportedUnreadable) onProblem({ kind: 'unreadable', file })
    reportedUnreadable = true
    return error
  }

  // Tutte le sessioni; lancia se il file c'è ma non si può leggere né mettere da parte.
  function readAll() {
    let text
    try {
      text = io.readFileSync(file, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return {}
      throw unreadable(error)
    }
    try {
      const sessions = JSON.parse(text)
      if (sessions && typeof sessions === 'object' && !Array.isArray(sessions)) return sessions
    } catch { /* rovinato: sotto */ }
    const copy = copyPath()
    try {
      io.renameSync(file, copy)
    } catch {
      try { io.copyFileSync(file, copy) } catch (error) { throw unreadable(error) }
      // La copia è al sicuro: il file rovinato si toglie, perché la lettura successiva non lo metta da parte di nuovo.
      try { io.rmSync(file, { force: true }) } catch { /* verrà sostituito dal prossimo salvataggio */ }
    }
    report('damaged', copy)
    return {}
  }

  function load(key) {
    try {
      return readAll()[key] || null
    } catch {
      unseen.add(key)
      return null
    }
  }

  function save(key, session) {
    const sessions = readAll()
    if (unseen.has(key) && sessions[key]) {
      const copy = copyPath()
      io.copyFileSync(file, copy)
      report('replaced', copy)
    }
    unseen.delete(key)
    sessions[key] = session
    io.mkdirSync(path.dirname(file), { recursive: true })
    // Scrittura atomica: con bozze grandi (immagini incorporate) un arresto a metà lascerebbe il file troncato e, alla riapertura, tutte le sessioni perse.
    writeFileAtomic(file, JSON.stringify(sessions))
  }

  // Riscrive tutte le sessioni (un progetto spostato): senza un file leggibile non c'è niente da riscrivere.
  function update(change) {
    let sessions
    try { sessions = readAll() } catch { return }
    if (Object.keys(sessions).length) writeFileAtomic(file, JSON.stringify(change(sessions), null, 2))
  }

  function pendingCopy() {
    try { return io.readFileSync(noticeFile, 'utf8') || null } catch { return null }
  }

  function dismiss() {
    try { io.rmSync(noticeFile, { force: true }) } catch { /* l'avviso tornerà al prossimo avvio */ }
  }

  return { load, save, update, pendingCopy, dismiss }
}

module.exports = { createSessionsStore }
