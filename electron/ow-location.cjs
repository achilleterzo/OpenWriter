const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

/**
 * Dove stanno i dati di un progetto. Di norma in `<progetto>/.ow`; per le cartelle scelte dall'utente (per non lasciare nulla in un
 * repository) in `<dati dell'app>/project-data/<id>`, con l'elenco in `<dati dell'app>/external-projects.json` → { cartella: id }.
 * Tutto il programma chiede qui il percorso: nessuno deve comporre `.ow` da sé.
 *
 * Il percorso dei dati dell'app viaggia in una variabile d'ambiente, così lo ereditano i worker_threads.
 */
const DIRECTORY_NAME = '.ow'
const ENVIRONMENT_KEY = 'OPENWRITER_OW_HOME'
const REGISTRY_NAME = 'external-projects.json'
const DATA_NAME = 'project-data'
// L'elenco lo scrive solo l'app: gli altri processi (server MCP) lo rileggono al massimo ogni tanto.
const CACHE_MS = 500

let cache = null

function configure(dataDirectory) {
  process.env[ENVIRONMENT_KEY] = path.resolve(dataDirectory)
  cache = null
}

const home = () => process.env[ENVIRONMENT_KEY] || ''
const registryFile = () => path.join(home(), REGISTRY_NAME)
const keyOf = (directory) => {
  const resolved = path.resolve(directory)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

// Voci { chiave: { path, id } }. Un elenco rovinato non si riscrive: i dati dei progetti resterebbero orfani.
function readRegistry() {
  if (!home()) return new Map()
  const file = registryFile()
  if (cache && cache.file === file && Date.now() - cache.at < CACHE_MS) return cache.entries
  let parsed = {}
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`${REGISTRY_NAME}: ${error.message}`)
  }
  const entries = new Map(Object.entries(parsed).filter(([, id]) => /^[A-Za-z0-9._-]+$/.test(String(id)) && !String(id).startsWith('.')).map(([directory, id]) => [keyOf(directory), { path: directory, id }]))
  cache = { file, at: Date.now(), entries }
  return entries
}

function writeRegistry(entries) {
  const { writeFileAtomic } = require('./atomic-write.cjs')
  fs.mkdirSync(home(), { recursive: true })
  writeFileAtomic(registryFile(), `${JSON.stringify(Object.fromEntries([...entries.values()].map((entry) => [entry.path, entry.id])), null, 2)}\n`)
  cache = { file: registryFile(), at: Date.now(), entries }
}

const externalDirectory = (id) => path.join(home(), DATA_NAME, id)
const isExternal = (directory) => readRegistry().has(keyOf(directory))

// La cartella dei dati di `directory`.
function owDir(directory) {
  const entry = readRegistry().get(keyOf(directory))
  return entry ? externalDirectory(entry.id) : path.join(directory, DIRECTORY_NAME)
}

// `directory` è un progetto (ha dati suoi, dentro o fuori)?
function hasOw(directory) {
  if (isExternal(directory)) return true
  try { return fs.statSync(path.join(directory, DIRECTORY_NAME)).isDirectory() } catch { return false }
}

/**
 * Sposta i dati di un progetto fuori dalla cartella (`external`) o di nuovo dentro. Si copia, si cambia l'elenco e solo alla fine si
 * toglie l'originale: un errore a metà lascia i dati dov'erano.
 */
function setExternal(directory, external) {
  if (!home()) throw new Error('The application data directory is not configured')
  const project = path.resolve(directory)
  const entries = new Map(readRegistry())
  const key = keyOf(project)
  const inside = path.join(project, DIRECTORY_NAME)
  if (Boolean(external) === entries.has(key)) return false
  if (external) {
    const name = path.basename(project).replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40) || 'project'
    const id = `${name}-${crypto.randomBytes(6).toString('hex')}`
    const target = externalDirectory(id)
    fs.mkdirSync(target, { recursive: true })
    if (fs.existsSync(inside)) fs.cpSync(inside, target, { recursive: true })
    entries.set(key, { path: project, id })
    writeRegistry(entries)
    fs.rmSync(inside, { recursive: true, force: true })
  } else {
    const source = externalDirectory(entries.get(key).id)
    // Una `.ow` comparsa nel frattempo (per esempio da un checkout) non si sovrascrive.
    if (fs.existsSync(inside) && fs.readdirSync(inside).length) {
      const error = new Error('The project folder already contains a .ow folder')
      error.code = 'OW_EXISTS'
      throw error
    }
    if (fs.existsSync(source)) fs.cpSync(source, inside, { recursive: true })
    else fs.mkdirSync(inside, { recursive: true })
    entries.delete(key)
    writeRegistry(entries)
    fs.rmSync(source, { recursive: true, force: true })
  }
  return true
}

// Una cartella è stata spostata o rinominata dal programma: le voci sue e di quelle al suo interno la seguono.
function relocate(from, to) {
  const entries = new Map(readRegistry())
  const source = path.resolve(from)
  let changed = false
  for (const [key, entry] of [...entries]) {
    const relative = path.relative(source, entry.path)
    if (relative.startsWith('..') || path.isAbsolute(relative)) continue
    const moved = path.join(path.resolve(to), relative)
    entries.delete(key)
    entries.set(keyOf(moved), { path: moved, id: entry.id })
    changed = true
  }
  if (changed) writeRegistry(entries)
}

/**
 * `.ow/.gitignore`: ciò che è personale, legato a questo computer o voluminoso non finisce in un commit per sbaglio. Restano fuori
 * dall'elenco (quindi versionabili) la configurazione condivisa: impostazioni, contesto, skill, memoria, segni delle cartelle,
 * server MCP e icona. Si scrive solo se manca: le modifiche dell'utente restano.
 */
const GITIGNORE = `# Created by OpenWriter. Personal, machine-specific or bulky data stays out of Git.
# Edit this file to change what is shared: OpenWriter does not overwrite it.
chat/
history/
notes/
bookmarks/
browser-history.json
browser-history-agent.json
web/
web.json
image-descriptions/
links.json
references.json
*.tmp
`

function ensureGitignore(directory) {
  if (isExternal(directory)) return
  const folder = path.join(directory, DIRECTORY_NAME)
  if (!fs.existsSync(folder)) return
  try {
    fs.writeFileSync(path.join(folder, '.gitignore'), GITIGNORE, { flag: 'wx' })
  } catch (error) {
    if (error.code !== 'EEXIST') console.error('Impossibile scrivere .ow/.gitignore:', error.message)
  }
}

module.exports = { DIRECTORY_NAME, configure, owDir, hasOw, isExternal, setExternal, relocate, ensureGitignore }
