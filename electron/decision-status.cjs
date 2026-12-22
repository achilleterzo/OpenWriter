const fs = require('node:fs')
const path = require('node:path')

/**
 * Le decisioni (ADR) non più valide. Un documento in una cartella segnata `adr` dichiara il suo stato nell'intestazione: `Status: …` (o `Stato: …`,
 * anche nel front matter) oppure un titolo "Status" con lo stato sotto. Una decisione superata o deprecata resta dov'è e si trova ancora: nelle
 * ricerche (dell'assistente, degli agenti e della Home) è segnalata e va in fondo.
 */
const HEADER_LINES = 40
const HEADER_BYTES = 8192
const SUPERSEDED = /^(superseded|replaced|superat[ao]|sostituit[ao])\b/i
const DEPRECATED = /^(deprecated|obsolete|deprecat[ao]|obsolet[ao])\b/i
// "Accepted · superseded by 0012": accettata un tempo, poi superata.
const LATER_SUPERSEDED = /^(accepted|accettat[ao])\b.*\b(superseded by|superat[ao] da|sostituit[ao] da)\b/i

// Il testo dello stato dichiarato, senza la formattazione; null se l'intestazione non ne ha.
function declaredStatus(text) {
  const lines = []
  let fenced = false
  for (const line of String(text).split(/\r?\n/).slice(0, HEADER_LINES)) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue }
    if (!fenced) lines.push(line.trim())
  }
  const clean = (value) => value.replace(/[*_`[\]]/g, '').replace(/\([^)]*\.md[^)]*\)/gi, '').trim()
  for (let index = 0; index < lines.length; index += 1) {
    const field = /^(?:[-*]\s+)?(?:\*\*|__)?(?:status|stato)(?:\*\*|__)?\s*:(?:\*\*|__)?\s*(.+)$/i.exec(lines[index])
    if (field) return clean(field[1]).replace(/^["']|["']$/g, '')
    if (/^#{1,6}\s+(status|stato)\s*$/i.test(lines[index])) {
      const next = lines.slice(index + 1).find(Boolean)
      return next ? clean(next) : null
    }
  }
  return null
}

// { state: 'superseded' | 'deprecated', status } per una decisione non più valida, altrimenti null.
function outdatedDecision(text) {
  const status = declaredStatus(text)
  if (!status) return null
  const state = SUPERSEDED.test(status) || LATER_SUPERSEDED.test(status) ? 'superseded' : DEPRECATED.test(status) ? 'deprecated' : null
  return state ? { state, status: status.slice(0, 120) } : null
}

const fold = (value) => (process.platform === 'win32' ? value.toLowerCase() : value)
const inside = (folder, relative) => folder === '' || fold(relative).startsWith(`${fold(folder)}/`)

function readHeader(file) {
  let handle = null
  try {
    handle = fs.openSync(file, 'r')
    const buffer = Buffer.alloc(HEADER_BYTES)
    return buffer.toString('utf8', 0, fs.readSync(handle, buffer, 0, HEADER_BYTES, 0))
  } catch { return '' } finally { if (handle !== null) fs.closeSync(handle) }
}

/**
 * I risultati di una ricerca con le decisioni non più valide segnalate (`outdated`) e spostate in fondo, senza cambiare l'ordine tra le altre.
 * `locate(result)` → { root, relative, folders }: il progetto da cui viene, il percorso al suo interno e le sue cartelle segnate `adr`.
 */
function markOutdated(results, locate) {
  const known = new Map()
  const marked = results.map((result) => {
    const { root, relative, folders } = locate(result)
    if (!root || !folders.some((folder) => inside(folder, relative))) return result
    const file = path.join(root, relative)
    if (!known.has(file)) known.set(file, outdatedDecision(readHeader(file)))
    const outdated = known.get(file)
    return outdated ? { ...result, outdated } : result
  })
  return [...marked.filter((result) => !result.outdated), ...marked.filter((result) => result.outdated)]
}

module.exports = { declaredStatus, outdatedDecision, markOutdated }
