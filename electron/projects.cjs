const fs = require('node:fs')
const path = require('node:path')
const { samePath } = require('./path-compare.cjs')
const { owDir } = require('./ow-location.cjs')

const MAX_PROJECTS = 100

/**
 * Elenco dei progetti conosciuti (cartelle di lavoro), salvato in userData/projects.json come
 * [{ path, openedAt }] dal più recente. Il nome mostrato è quello scelto nelle impostazioni del progetto (`name` in .ow/project.json), se c'è; altrimenti il nome della cartella.
 */
// Il nome scelto per il progetto, o '' (nessun file, file rotto o nome vuoto).
function customName(directory) {
  try {
    const name = JSON.parse(fs.readFileSync(path.join(owDir(directory), 'project.json'), 'utf8')).name
    return typeof name === 'string' ? name.trim() : ''
  } catch { return '' }
}

// `describe(cartella)`: { name, missing } senza leggere il disco del progetto (la cache, vedi project-cache.cjs); senza, si legge ogni volta.
function createProjectsStore({ filePath, describe = (directory) => ({ name: customName(directory), missing: !fs.existsSync(directory) }) }) {
  const read = () => {
    try {
      const list = JSON.parse(fs.readFileSync(filePath(), 'utf8'))
      return Array.isArray(list) ? list.filter((item) => item && typeof item.path === 'string') : []
    } catch { return [] }
  }

  function write(list) {
    fs.mkdirSync(path.dirname(filePath()), { recursive: true })
    fs.writeFileSync(filePath(), JSON.stringify(list.slice(0, MAX_PROJECTS), null, 2))
  }

  const same = samePath

  // Registra (o riporta in cima) un progetto appena aperto.
  function touch(project) {
    if (!project) return
    const list = read().filter((item) => !same(item.path, project))
    list.unshift({ path: path.resolve(project), openedAt: new Date().toISOString() })
    write(list)
  }

  function remove(project) {
    write(read().filter((item) => !same(item.path, project)))
  }

  // Il progetto è stato spostato: la voce cambia percorso e resta dov'è nell'elenco.
  function replace(from, to) {
    const list = read()
    const index = list.findIndex((item) => same(item.path, from))
    if (index === -1) return
    list[index] = { ...list[index], path: path.resolve(to) }
    write(list.filter((item, position) => position === index || !same(item.path, to)))
  }

  // `missing`: la cartella non esiste più (spostata o cancellata); resta nell'elenco finché non la si toglie.
  function list() {
    return read().map((item) => {
      const { name, missing } = describe(item.path)
      return { path: item.path, name: name || path.basename(item.path) || item.path, openedAt: item.openedAt, missing }
    })
  }

  return { touch, remove, replace, list }
}

module.exports = { createProjectsStore, customName }
