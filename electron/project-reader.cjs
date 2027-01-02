const fs = require('node:fs')
const path = require('node:path')
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads')
const { iconFiles, MIME_TYPES } = require('./project-icon.cjs')
const { findOwners } = require('./project-owner.cjs')
const { createFolderMarksStore } = require('./folder-marks.cjs')
const { createReferencesStore } = require('./project-references.cjs')
const { markOutdated } = require('./decision-status.cjs')
const { owDir } = require('./ow-location.cjs')

/**
 * Legge i dischi dei progetti per la cache (project-cache.cjs) fuori dal thread principale: un disco fermo o lento non blocca l'applicazione. C'è un thread per
 * volume (lettera di disco o condivisione di rete), così quello lento non fa aspettare gli altri. Le letture sono sincrone di proposito: occupano solo il loro
 * thread, mentre quelle asincrone userebbero i pochi thread di libuv, comuni a tutto il processo.
 */
const attempt = (action, fallback) => { try { return action() } catch { return fallback } }

// Le opzioni di `.ow/project.json`; un file illeggibile non fa indicizzare né condividere.
function settingsOf(file) {
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (error) {
    return error.code === 'ENOENT' ? { name: '', searchIndex: true, shared: true } : { name: '', searchIndex: false, shared: false }
  }
  try {
    const parsed = JSON.parse(text)
    const searchIndex = parsed.options?.searchIndex !== false
    return { name: typeof parsed.name === 'string' ? parsed.name.trim() : '', searchIndex, shared: searchIndex && parsed.options?.sharedKnowledge !== false }
  } catch { return { name: '', searchIndex: false, shared: false } }
}

const hasWebPages = (root) => attempt(() => fs.readdirSync(path.join(owDir(root), 'web')), []).some((name) => name.toLowerCase().endsWith('.md'))

const operations = {
  // Quel che serve a una ricerca, letto al momento (mai dalla cache: chi ha appena smesso di condividere non deve comparire): opzioni, pagine web e segni delle cartelle.
  look(root) {
    if (!fs.existsSync(root)) return { missing: true, searchIndex: false, shared: false, web: false, marks: [] }
    const marks = attempt(() => createFolderMarksStore({ getProjectPath: () => root }).list(), [])
    return { ...settingsOf(path.join(owDir(root), 'project.json')), missing: false, web: hasWebPages(root), marks }
  },
  // Le cartelle di riferimento di un progetto non aperto.
  references: (root) => attempt(() => createReferencesStore({ getProjectPath: () => root }).list(), []),
  // Le decisioni superate tra questi passaggi ([{ id, relative, folders }]): [{ id, outdated }].
  outdated: (root, items) => markOutdated(items, (item) => ({ root, relative: item.relative, folders: item.folders })).filter((item) => item.outdated).map(({ id, outdated }) => ({ id, outdated })),
  // Nome, opzioni, pagine web salvate e icona (`image`: { kind, buffer }) di un progetto; `{ missing: true }` se la cartella non c'è.
  read(root) {
    if (!fs.existsSync(root)) return { missing: true }
    const files = iconFiles(root)
    const kind = Object.keys(MIME_TYPES).find((candidate) => fs.existsSync(files[candidate]))
    const image = kind ? attempt(() => ({ kind, buffer: fs.readFileSync(files[kind]) }), null) : null
    return { ...settingsOf(path.join(owDir(root), 'project.json')), web: hasWebPages(root), missing: false, image }
  },
  // I sotto-progetti, o null se la cartella non c'è (quelli ricordati restano).
  owners: (root) => (fs.existsSync(root) ? findOwners(root) : null),
}

if (!isMainThread && workerData?.type === 'project-reader') {
  parentPort.on('message', ({ id, op, root, data }) => {
    try { parentPort.postMessage({ id, result: operations[op](root, data) }) } catch (error) { parentPort.postMessage({ id, error: String(error?.message || error) }) }
  })
}

// → `run(op, cartella, dati)`: esegue l'operazione nel thread del volume di quella cartella.
function createProjectReader() {
  const volumes = new Map() // radice del volume → { worker, pending }
  let nextId = 1

  function volumeOf(root) {
    const key = path.parse(root).root.toLowerCase()
    const known = volumes.get(key)
    if (known) return known
    const volume = { worker: new Worker(__filename, { workerData: { type: 'project-reader' } }), pending: new Map() }
    const fail = (error) => {
      if (volumes.get(key) === volume) volumes.delete(key)
      for (const { reject } of volume.pending.values()) reject(error)
      volume.pending.clear()
    }
    volume.worker.on('message', ({ id, result, error }) => {
      const request = volume.pending.get(id)
      if (!request) return
      volume.pending.delete(id)
      // Senza richieste in corso il thread non tiene vivo il processo.
      if (!volume.pending.size) volume.worker.unref()
      if (error) request.reject(new Error(error)); else request.resolve(result)
    })
    volume.worker.on('error', fail)
    volume.worker.on('exit', (code) => fail(new Error(`The project reader stopped (code ${code})`)))
    volumes.set(key, volume)
    return volume
  }

  return function run(op, directory, data) {
    const root = path.resolve(directory)
    return new Promise((resolve, reject) => {
      const volume = volumeOf(root)
      const id = nextId++
      volume.pending.set(id, { resolve, reject })
      volume.worker.ref()
      volume.worker.postMessage({ id, op, root, data })
    })
  }
}

module.exports = { createProjectReader }
