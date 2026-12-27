const fs = require('node:fs')
const path = require('node:path')
const { t } = require('./i18n.cjs')
const { writeFileAtomic } = require('./atomic-write.cjs')
const { ownerRoot, findOwners, isInside } = require('./project-owner.cjs')

/**
 * Segni sulle cartelle di un progetto, salvati in `.ow/folders.json` come [ { path: 'docs/adr', marks: ['adr'] } ].
 * - `documentation`, `adr` (Decision Record), `design`, `source` (codice), `bibliography` (le fonti), `manuscript` (il testo dell'opera), `sheets`
 *   (le schede): la cartella è un riferimento importante, di quel tipo, e l'assistente e gli agenti sanno come trattarlo;
 * - `excluded`: la cartella (con le sottocartelle) resta fuori dalle ricerche dell'assistente e degli agenti; la trova solo la ricerca della Home.
 *   È un filtro al momento della ricerca: l'indice la contiene comunque, altrimenti la ricerca globale non potrebbe trovarla.
 * I segni li mettono l'utente (dall'albero) e, se lo chiede, l'assistente o un agente (`mark_folder`). Una cartella sta nella `.ow` più vicina sopra di essa (vedi project-owner.cjs) e sul disco il percorso è
 * relativo a quella `.ow`; chi usa l'archivio vede percorsi relativi al progetto. Anche la radice si segna (percorso ''), e la radice di un
 * sotto-progetto sta nella sua `.ow`: così vale sia aprendolo da solo sia dal progetto che lo contiene.
 */
const MARKS = ['documentation', 'adr', 'design', 'source', 'bibliography', 'manuscript', 'sheets', 'excluded']
// Le etichette con cui si può restringere una ricerca ("excluded" non è un'etichetta: toglie).
const LABELS = MARKS.filter((mark) => mark !== 'excluded')
const MAX_FOLDERS = 200
// Che cosa dice a un assistente ogni segno: il nome, e per quelli che cambiano il modo di lavorare anche come trattare il contenuto.
const MEANINGS = {
  documentation: 'documentation',
  adr: 'decision records (ADR or similar)',
  design: 'design: how the project is meant to be, read it before proposing changes',
  source: 'source code',
  bibliography: 'source material written by others (articles, excerpts, interviews, research): cite the file when you use it, do not rewrite it and do not take it as the author\'s voice or opinion',
  manuscript: 'the manuscript (the chapters or articles of the work itself): the reference for style, tone and what has already been said',
  sheets: 'reference sheets (characters, places, glossary, timeline): the truth to check consistency against',
  excluded: 'EXCLUDED from search',
}
// I sotto-progetti si cercano scorrendo le cartelle: una ricerca su molti progetti (anche una per sinonimo) riusa l'elenco per qualche secondo.
const OWNERS_TTL = 5000
const ownersCache = new Map()

const posix = (value) => value.split(path.sep).join('/')
const fold = (value) => (process.platform === 'win32' ? value.toLowerCase() : value)
const within = (folder, relative) => folder === '' || fold(relative) === fold(folder) || fold(relative).startsWith(`${fold(folder)}/`)
const isDirectory = (target) => { try { return fs.statSync(target).isDirectory() } catch { return false } }
const hasOw = (directory) => fs.existsSync(path.join(directory, '.ow'))
const marksFile = (base) => path.join(base, '.ow', 'folders.json')
const cleanMarks = (marks) => MARKS.filter((mark) => Array.isArray(marks) && marks.includes(mark))

function subProjects(root) {
  const known = ownersCache.get(root)
  if (known && Date.now() - known.at < OWNERS_TTL) return known.list
  const list = findOwners(root)
  ownersCache.set(root, { at: Date.now(), list })
  return list
}

function readAt(base) {
  try {
    const list = JSON.parse(fs.readFileSync(marksFile(base), 'utf8'))
    return Array.isArray(list) ? list.filter((item) => item && typeof item.path === 'string') : []
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw new Error(t('{basename} is not valid JSON: fix it or remove it', { basename: 'folders.json' }))
  }
}

function writeAt(base, list) {
  fs.mkdirSync(path.join(base, '.ow'), { recursive: true })
  writeFileAtomic(marksFile(base), JSON.stringify(list.filter((item) => item.marks.length), null, 2))
}

function createFolderMarksStore({ getProjectPath }) {
  const project = () => {
    const current = getProjectPath()
    if (!current) throw new Error(t('No project open'))
    return path.resolve(current)
  }

  // La cartella indicata (assoluta o relativa al progetto, anche la radice), verificata: dentro il progetto, non `.ow`.
  function resolveFolder(folder) {
    const root = project()
    const target = path.resolve(root, String(folder || ''))
    const relative = path.relative(root, target)
    if (!isInside(root, target) || relative.split(path.sep).includes('.ow')) throw new Error(t('Path is outside the project'))
    return target
  }

  // Tutti i segni del progetto e dei suoi sotto-progetti: [{ path, marks, missing }].
  function list() {
    const root = project()
    const found = new Map()
    for (const base of [root, ...subProjects(root)]) {
      for (const entry of readAt(base)) {
        const absolute = path.join(base, entry.path)
        const relative = posix(path.relative(root, absolute))
        // Una cartella diventata sotto-progetto dopo essere stata segnata compare in due `.ow`: i segni si uniscono.
        const marks = cleanMarks([...(found.get(fold(relative))?.marks || []), ...cleanMarks(entry.marks)])
        if (marks.length) found.set(fold(relative), { path: relative, marks, missing: !fs.existsSync(absolute) })
      }
    }
    return [...found.values()]
  }

  // Accende o spegne un segno di una cartella; risponde con i segni che restano.
  function set(folder, mark, on) {
    if (!MARKS.includes(mark)) throw new Error(`Unknown folder mark: ${mark}`)
    const target = resolveFolder(folder)
    // Si segna solo una cartella che c'è; togliere un segno vale anche per una sparita.
    if (on && !isDirectory(target)) throw new Error(t('Folder not found: {path}', { path: String(folder) }))
    const above = ownerRoot(project(), target)
    const base = hasOw(target) ? target : above
    // Le `.ow` che possono parlare di questa cartella: la sua (se è un progetto) e quella che la contiene.
    const places = [...new Set([base, above])].map((place) => {
      const relative = posix(path.relative(place, target))
      const entries = readAt(place)
      return { place, relative, entries, index: entries.findIndex((entry) => fold(entry.path) === fold(relative)) }
    })
    const current = cleanMarks(places.flatMap(({ entries, index }) => (index === -1 ? [] : cleanMarks(entries[index].marks))))
    const marks = cleanMarks(on ? [...current, mark] : current.filter((item) => item !== mark))
    const [own, ...others] = places
    if (own.index === -1) {
      if (marks.length) {
        if (own.entries.length >= MAX_FOLDERS) throw new Error(t('Too many marked folders: remove some marks first'))
        own.entries.push({ path: own.relative, marks })
        writeAt(own.place, own.entries)
      }
    } else {
      own.entries[own.index] = { path: own.relative, marks }
      writeAt(own.place, own.entries)
    }
    for (const other of others) {
      if (other.index === -1) continue
      other.entries.splice(other.index, 1)
      writeAt(other.place, other.entries)
    }
    return marks
  }

  // Una cartella è stata spostata o rinominata (percorsi assoluti, già sul disco): i segni suoi e delle sottocartelle la seguono.
  function relocate(from, to) {
    const root = project()
    const source = path.resolve(from)
    const destination = path.resolve(to)
    const moved = []
    for (const base of [root, ...findOwners(root)]) {
      let entries
      try { entries = readAt(base) } catch { continue }
      const kept = entries.filter((entry) => {
        const absolute = path.join(base, entry.path)
        if (!isInside(source, absolute)) return true
        moved.push({ absolute: path.join(destination, path.relative(source, absolute)), marks: cleanMarks(entry.marks) })
        return false
      })
      if (kept.length !== entries.length) writeAt(base, kept)
    }
    ownersCache.delete(root)
    for (const item of moved) {
      if (!isInside(root, item.absolute)) continue
      const base = ownerRoot(root, item.absolute)
      const relative = posix(path.relative(base, item.absolute))
      writeAt(base, [...readAt(base).filter((entry) => fold(entry.path) !== fold(relative)), { path: relative, marks: item.marks }])
    }
  }

  return { list, set, relocate }
}

// Lo strumento `mark_folder` dell'assistente e degli agenti: aggiunge (o toglie) uno o più segni e risponde con ciò che la cartella ha adesso.
function markFolder(store, { path: folder, marks, remove } = {}) {
  const given = String(folder ?? '').trim().replace(/\\/g, '/')
  if (!given) throw new Error('Missing parameter "path" (use "." for the project root)')
  if (given.startsWith('@')) throw new Error('Reference folders and other projects are read-only: only folders of this project can be marked')
  const wanted = [...new Set((Array.isArray(marks) ? marks : String(marks ?? '').split(',')).map((mark) => String(mark).trim().toLowerCase()).filter(Boolean))]
  if (!wanted.length) throw new Error(`Missing parameter "marks": use ${MARKS.join(', ')}`)
  // Tutti i nomi si controllano prima di cambiare qualcosa: una richiesta sbagliata non resta applicata a metà.
  const unknown = wanted.filter((mark) => !MARKS.includes(mark))
  if (unknown.length) throw new Error(`Unknown folder mark "${unknown.join(', ')}": use ${MARKS.join(', ')}`)
  const off = remove === true || /^(true|1)$/i.test(String(remove ?? ''))
  let current = []
  for (const mark of wanted) current = store.set(given, mark, !off)
  const name = given === '.' ? 'The project root' : `The folder ${given.replace(/\/+$/, '')}`
  return `${name} is now ${current.length ? `marked: ${current.join(', ')}` : 'not marked'}.${!off && wanted.includes('excluded') ? ' It is now left out of the searches.' : ''}${off && wanted.includes('excluded') ? ' It is searched again.' : ''}`
}

// Le cartelle escluse di un progetto (relative, con "/"). Un file rovinato non deve far fallire una ricerca: qui vale come vuoto.
function excludedFolders(directory) {
  if (!directory) return []
  try { return excludedIn(createFolderMarksStore({ getProjectPath: () => directory }).list()) } catch { return [] }
}
const excludedIn = (entries) => entries.filter((entry) => entry.marks.includes('excluded')).map((entry) => entry.path)

// Le cartelle escluse che valgono per una ricerca ristretta a `folder`: chi indica espressamente una cartella esclusa (o una dentro) la cerca.
const activeExclusions = (excluded, folder = '') => excluded.filter((item) => !folder || !within(item, folder))

// L'etichetta chiesta da una ricerca: '' se non è chiesta; un nome sconosciuto è un errore che dice quali ci sono.
function searchLabel(value) {
  const label = String(value ?? '').trim().toLowerCase()
  if (label && !LABELS.includes(label)) throw new Error(`Unknown folder label "${label}": use ${LABELS.join(', ')}`)
  return label
}

const nothingLabelled = (query, label) => `Nothing found for “${query}” in the folders marked "${label}". Try other words${label === 'source' ? ', or use search_files with label="source" (code is not indexed)' : ', or search without label'}.`

// Le cartelle di un progetto con quell'etichetta (relative, con "/"): una dentro un'altra già presa non si ripete.
function labelledFolders(directory, label) {
  if (!directory) return []
  let entries = []
  try { entries = createFolderMarksStore({ getProjectPath: () => directory }).list() } catch { return [] }
  return labelledIn(entries, label)
}
// Le stesse due scelte su segni già letti (per chi li ha chiesti a un altro thread, vedi project-reader.cjs).
function labelledIn(entries, label) {
  const found = entries.filter((entry) => !entry.missing && entry.marks.includes(label)).map((entry) => entry.path)
  return found.filter((folder) => !found.some((other) => other !== folder && within(other, folder)))
}

const isExcluded = (excluded, relative) => excluded.some((item) => within(item, relative))

// Il testo che dice a un assistente quali cartelle contano e quali restano fuori; '' senza segni.
function describeMarks(entries) {
  const lines = entries.filter((entry) => !entry.missing).map((entry) => `- ${entry.path ? `${entry.path}/` : 'the whole project (its root folder)'}: ${entry.marks.map((mark) => MEANINGS[mark]).join('; ')}`)
  if (!lines.length) return ''
  const notes = []
  if (entries.some((entry) => LABELS.some((label) => entry.marks.includes(label)))) notes.push(`search_knowledge and search_files take a label (${LABELS.join(', ')}) to look only in the folders marked so.`)
  if (entries.some((entry) => entry.marks.includes('adr'))) notes.push('A decision record in an ADR folder whose Status says superseded or deprecated is no longer valid: search_knowledge flags it.')
  if (entries.some((entry) => entry.marks.includes('source'))) notes.push('search_knowledge does not index code: look in a source code folder with search_files and a glob.')
  if (entries.some((entry) => entry.marks.includes('excluded'))) notes.push('search_files and search_knowledge skip an excluded folder, unless their path points into it: do that only when the user asks for what is there.')
  return [...lines, ...notes].join('\n')
}

module.exports = { createFolderMarksStore, excludedFolders, activeExclusions, isExcluded, searchLabel, labelledFolders, excludedIn, labelledIn, nothingLabelled, describeMarks, markFolder, MARKS, LABELS }
