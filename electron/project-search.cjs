const fs = require('node:fs')
const path = require('node:path')
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads')
const { decodeBytes } = require('./text-encoding.cjs')

/**
 * Ricerca nei file di un progetto, letterale o con espressione regolare: è la stessa per l'assistente interno e per il server MCP.
 * Restituisce l'elenco dei file che contengono il testo (output "files", il più economico: poi si leggono solo quelli), le righe (output "lines",
 * con contesto facoltativo) o solo i conti (output "count"). Salta `.ow`, `.git`, `node_modules`, le cartelle nascoste, i file troppo grandi e i binari.
 *
 * Cartelle e file si leggono in parallelo (su un disco di rete il tempo è quasi tutto attesa), ma si esaminano nell'ordine dell'albero: i risultati, e dove
 * vengono tagliati, non dipendono da quale lettura finisce prima.
 *
 * Si cerca sempre in un worker: leggere un progetto intero, su un disco lento, non deve fermare l'applicazione. Allo scadere di BUDGET_MS la ricerca si ferma
 * tra un file e l'altro e restituisce quel che ha trovato, dicendolo. Se non si ferma da sé (una regex catastrofica, con il backtracking, o una lettura bloccata)
 * il worker si interrompe dopo HARD_TIMEOUT_MS. Se il worker non parte (ambiente senza worker_threads) si cerca nel thread, rifiutando i pattern con
 * quantificatori annidati.
 */
const SKIPPED_NAMES = new Set(['.ow', '.git', 'node_modules'])
const DEFAULT_EXTENSIONS = /\.(md|markdown|mdown|txt)$/i
const MAX_FILE_BYTES = 64 * 1024 * 1024
// Abbastanza per un'alternanza di decine di nomi (un inventario: a|b|c|…); la regex gira comunque in un worker con scadenza.
const MAX_PATTERN_CHARS = 2000
const DEFAULT_RESULTS = 50
const MAX_RESULTS = 500
const MAX_CONTEXT = 5
const MAX_LINE_CHARS = 240
const MAX_OUTPUT_CHARS = 30000
const MAX_VISITED_FILES = 20000
const BUDGET_MS = 20000
const HARD_TIMEOUT_MS = 30000
// Letture insieme: una in meno dei thread che Node usa per i file (4), così le altre operazioni del processo (un salvataggio) non aspettano la ricerca.
const PARALLEL_READS = 3

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// "*.md, src/**/*.js" → espressioni regolari: senza "/" si confronta il nome del file, altrimenti il percorso relativo.
function globMatchers(glob) {
  return String(glob || '').split(',').map((item) => item.trim()).filter(Boolean).map((item) => {
    const byPath = item.includes('/')
    const source = escapeRegExp(item.replace(/\\/g, '/')).replace(/\\\*\\\*\//g, '(?:.*/)?').replace(/\\\*\\\*/g, '.*').replace(/\\\*/g, '[^/]*').replace(/\\\?/g, '[^/]')
    return { byPath, expression: new RegExp(`^${source}$`, 'i') }
  })
}

function buildExpression({ pattern, regex, caseSensitive }) {
  const source = String(pattern ?? '')
  if (!source.trim()) throw new Error('The pattern is empty')
  if (source.length > MAX_PATTERN_CHARS) throw new Error(`The pattern is too long (at most ${MAX_PATTERN_CHARS} characters): split it into several searches`)
  try { return new RegExp(regex ? source : escapeRegExp(source), caseSensitive ? '' : 'i') } catch (error) { throw new Error(error.message.startsWith('Invalid regular expression') ? error.message : `Invalid regular expression: ${error.message}`) }
}

// Coda di letture: al più PARALLEL_READS insieme. `first` passa davanti alle altre. Un compito non deve fallire: restituisce lui un valore di ripiego.
function readQueue() {
  const waiting = []
  let active = 0
  let stopped = false
  const pump = () => {
    while (!stopped && active < PARALLEL_READS && waiting.length) {
      active += 1
      const { task, resolve } = waiting.shift()
      task().then((value) => { active -= 1; resolve(value); pump() })
    }
  }
  const job = (task, resolve) => ({ task, resolve })
  return {
    // Più compiti insieme, davanti a tutti e nel loro ordine.
    first(tasks) {
      const jobs = []
      const promises = tasks.map((task) => new Promise((resolve) => { jobs.push(job(task, resolve)) }))
      waiting.unshift(...jobs)
      pump()
      return promises
    },
    stop() { stopped = true; waiting.length = 0 },
  }
}

// Quantificatore dentro un gruppo che a sua volta è quantificato, per esempio (a+)+ : tipico del backtracking esponenziale.
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/

async function runSearch(options) {
  const { root, start, output = 'files', context = 0, regex = false } = options
  const expression = buildExpression(options)
  const mode = ['files', 'lines', 'count'].includes(output) ? output : 'files'
  const limit = Math.min(MAX_RESULTS, Math.max(1, Math.round(Number(options.maxResults)) || DEFAULT_RESULTS))
  const around = Math.min(MAX_CONTEXT, Math.max(0, Math.round(Number(context)) || 0))
  const matchers = globMatchers(options.glob)
  // Testo non ancora salvato dei documenti aperti nell'editor ({ path, text }): vale al posto del file su disco, che è più vecchio.
  const key = (file) => (process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file))
  const unsaved = new Map((Array.isArray(options.overrides) ? options.overrides : []).filter((item) => item && item.path && typeof item.text === 'string').map((item) => [key(item.path), item.text]))
  let unsavedUsed = 0
  const results = []
  let filesSearched = 0
  // File che corrispondono al glob ma non si sono potuti cercare (troppo grandi, binari): senza dirlo, «nessun risultato» sembrerebbe «non c'è».
  const skipped = []
  let filesMatched = 0
  let totalMatches = 0
  let visited = 0
  let truncated = false
  let characters = 0
  const budget = Math.min(BUDGET_MS, options.budgetMs ?? BUDGET_MS)
  const deadline = Date.now() + budget
  let timedOut = false
  const expired = () => { if (!timedOut && Date.now() >= deadline) timedOut = true; return timedOut }
  const relative = (file) => path.relative(root, file).split(path.sep).join('/')

  const accept = (file, name) => {
    if (!matchers.length) return DEFAULT_EXTENSIONS.test(name)
    return matchers.some((matcher) => matcher.expression.test(matcher.byPath ? relative(file) : name))
  }

  // Una riga lunga (un paragrafo) si mostra attorno alla prima corrispondenza, non dall'inizio: altrimenti la parola trovata può restare fuori dal taglio.
  const snippet = (line) => {
    const trimmed = line.trim()
    if (trimmed.length <= MAX_LINE_CHARS) return trimmed
    const found = expression.exec(trimmed)
    if (!found || found.index + found[0].length <= MAX_LINE_CHARS - 20) return trimmed.slice(0, MAX_LINE_CHARS)
    const from = Math.max(0, found.index - 100)
    const to = Math.min(trimmed.length, found.index + Math.max(found[0].length, 1) + (MAX_LINE_CHARS - 100))
    return `${from > 0 ? '…' : ''}${trimmed.slice(from, to)}${to < trimmed.length ? '…' : ''}`
  }

  const queue = readQueue()

  // Il contenuto di un file: { text }, { unsaved }, { skipped: motivo } o {} se non si legge.
  const load = async (file) => {
    const edited = unsaved.get(key(file))
    if (edited !== undefined) return { text: edited, unsaved: true }
    let buffer
    try {
      const { size } = await fs.promises.stat(file)
      if (size > MAX_FILE_BYTES) return { skipped: `too large (${(size / 1048576).toFixed(1)} MB)` }
      buffer = await fs.promises.readFile(file)
    } catch { return {} }
    const decoded = decodeBytes(buffer)
    return decoded ? { text: decoded.text } : { skipped: 'binary' }
  }

  const searchFile = (file, loaded) => {
    if (loaded.skipped) skipped.push({ path: relative(file), reason: loaded.skipped })
    const content = loaded.text
    if (content === undefined) return
    if (loaded.unsaved) unsavedUsed += 1
    filesSearched += 1
    const lines = content.split(/\r?\n/)
    const hits = []
    for (let index = 0; index < lines.length; index += 1) if (expression.test(lines[index])) hits.push(index)
    if (!hits.length) return
    filesMatched += 1
    totalMatches += hits.length
    if (mode === 'count') return
    const name = relative(file)
    if (mode === 'files') {
      if (results.length < limit) results.push({ path: name, matches: hits.length })
      else truncated = true
      return
    }
    for (const index of hits) {
      if (results.length >= limit || characters > MAX_OUTPUT_CHARS) { truncated = true; return }
      const clip = (line) => line.trim().slice(0, MAX_LINE_CHARS)
      const entry = { path: name, line: index + 1, text: snippet(lines[index]) }
      if (around) {
        entry.before = lines.slice(Math.max(0, index - around), index).map(clip)
        entry.after = lines.slice(index + 1, index + 1 + around).map(clip)
      }
      characters += entry.text.length + (entry.before || []).concat(entry.after || []).join('').length + name.length + 20
      results.push(entry)
    }
  }

  // Cartelle escluse (assolute): si saltano. Chi chiama toglie da sé quelle che l'utente ha indicato espressamente (vedi project-tools.cjs).
  const inside = (folder, target) => { const rest = path.relative(key(folder), key(target)); return rest === '' || (!rest.startsWith('..') && !path.isAbsolute(rest)) }
  const excluded = Array.isArray(options.exclude) ? options.exclude : []
  const excludedSeen = new Set()
  // `only` (una ricerca per etichetta): si guardano solo queste cartelle, quelle dentro `start`; se `start` sta dentro una di esse, si guarda `start`.
  const wanted = Array.isArray(options.only) ? [...new Set(options.only.flatMap((folder) => (inside(start, folder) ? [folder] : inside(folder, start) ? [start] : [])))] : [start]
  const starts = wanted.filter((folder) => {
    const out = excluded.find((item) => inside(item, folder))
    if (out) excludedSeen.add(relative(out) || '.')
    return !out
  })

  const isExcluded = (folder) => excluded.some((item) => key(item) === key(folder))
  const listings = new Map()
  // Appena una cartella è elencata si chiedono le sue sottocartelle, davanti alle altre in coda: si va avanti più o meno nell'ordine in cui si esamineranno.
  const list = async (directory) => {
    let entries = []
    try { entries = await fs.promises.readdir(directory, { withFileTypes: true }) } catch { return [] }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    entries = entries.filter((entry) => !SKIPPED_NAMES.has(entry.name) && !entry.name.startsWith('.'))
    if (!expired()) prefetch(entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(directory, entry.name)).filter((folder) => !isExcluded(folder)))
    return entries
  }
  const prefetch = (folders) => {
    const promises = queue.first(folders.map((folder) => () => list(folder)))
    folders.forEach((folder, index) => listings.set(folder, promises[index]))
  }

  // I file da cercare, nell'ordine dell'albero.
  async function* walk(directory) {
    if (!listings.has(directory)) prefetch([directory])
    const entries = await listings.get(directory)
    listings.delete(directory)
    for (const entry of entries) {
      if (expired()) return
      if (visited > MAX_VISITED_FILES) { truncated = true; return }
      const full = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        if (isExcluded(full)) excludedSeen.add(relative(full))
        else yield* walk(full)
      }
      else if (accept(full, entry.name)) { visited += 1; yield full }
    }
  }

  async function* files() {
    for (const from of starts) {
      if (expired()) return
      let isFile = false
      try { isFile = (await fs.promises.stat(from)).isFile() } catch { /* cartella */ }
      if (isFile) yield from; else yield* walk(from)
    }
  }

  if (regex && NESTED_QUANTIFIER.test(String(options.pattern)) && options.guardNested) throw new Error('This regular expression can take exponential time (a quantified group with a quantifier inside): simplify it')
  // Le letture avviate e non ancora esaminate, in ordine.
  const reading = []
  const examine = async () => {
    const { file, loaded } = reading.shift()
    const result = await loaded
    searchFile(file, result)
  }
  for await (const file of files()) {
    reading.push({ file, loaded: queue.first([() => load(file)])[0] })
    if (reading.length >= PARALLEL_READS) await examine()
  }
  while (reading.length && !expired()) await examine()
  queue.stop()
  // Un testo letterale con i simboli di una regex senza risultati: probabilmente era un'espressione regolare.
  const hint = !regex && totalMatches === 0 && /[|()[\]\\^$*+?]/.test(String(options.pattern)) ? 'No literal matches. The pattern contains regular-expression symbols: if you meant a regular expression (for example a|b), pass regex=true.' : ''
  return { pattern: String(options.pattern), regex: Boolean(regex), output: mode, filesSearched, filesMatched, totalMatches, ...(unsavedUsed ? { unsavedEditsIncluded: unsavedUsed } : {}), ...(mode === 'count' ? {} : { shown: results.length, results }), ...(hint ? { hint } : {}), ...(skipped.length ? { skipped: skipped.slice(0, 10), skippedCount: skipped.length } : {}), ...(excludedSeen.size ? { excludedFolders: [...excludedSeen] } : {}), ...(timedOut ? { timedOut: true, truncated: true, note: `INCOMPLETE: the search stopped after ${Math.round(budget / 1000)} seconds, having searched only ${filesSearched} files (large project or slow disk): narrow it with path or glob` } : truncated ? { truncated: true, note: 'The result was cut: narrow it with path, glob or a more specific pattern, or raise maxResults' } : {}) }
}

// Dentro un worker: si esegue la ricerca e si risponde al thread principale.
if (!isMainThread && workerData?.type === 'project-search') {
  runSearch(workerData.options).then((value) => parentPort.postMessage({ ok: true, value }), (error) => parentPort.postMessage({ ok: false, error: error.message }))
}

function searchFiles(input) {
  // Senza `regex` esplicito, un pattern con "|" (alternanza a|b) o con simboli che solo una regex usa (\s \w \d , .* .+, [^…], (?:…)) si legge come
  // espressione regolare e il risultato lo dice; `regex: false` forza il testo letterale.
  const options = { ...input }
  let autoRegex = false
  if (options.regex === undefined || options.regex === null || options.regex === '') {
    autoRegex = /\||\\[swdbSWDB]|\.[*+]|\[\^|\(\?[:=!]/.test(String(options.pattern ?? ''))
    options.regex = autoRegex
  }
  const mark = (result) => (autoRegex ? { ...result, autoRegex: true } : result)
  // Un pattern sbagliato si rifiuta subito, senza avviare il worker.
  try { buildExpression(options) } catch (error) { return Promise.reject(error) }
  return new Promise((resolve, reject) => {
    let worker
    try { worker = new Worker(__filename, { workerData: { type: 'project-search', options } }) } catch {
      runSearch({ ...options, guardNested: true }).then((value) => resolve(mark(value)), reject)
      return
    }
    const timer = setTimeout(() => { worker.terminate(); reject(new Error(`The search did not finish within ${HARD_TIMEOUT_MS / 1000} seconds and was stopped: ${options.regex ? 'simplify the regular expression or ' : ''}narrow it with path or glob (a slow or sleeping disk can cause this: try again)`)) }, HARD_TIMEOUT_MS)
    worker.once('message', (message) => { clearTimeout(timer); worker.terminate(); if (message.ok) resolve(mark(message.value)); else reject(new Error(message.error)) })
    worker.once('error', (error) => { clearTimeout(timer); reject(error) })
  })
}

// Testo per un modello: una riga per file ("percorso (N)"), o per corrispondenza ("percorso:riga: testo"), con il contesto indentato.
function formatSearch(result) {
  const head = `${result.totalMatches} matches in ${result.filesMatched} files (${result.filesSearched} files searched${result.unsavedEditsIncluded ? `, ${result.unsavedEditsIncluded} with unsaved edits from the editor` : ''}) for ${result.regex ? 'regex' : 'text'} “${result.pattern}”${result.autoRegex ? ' (read as a regular expression because it contains regex symbols; pass regex=false for the literal text)' : ''}`
  const skippedNote = result.skippedCount ? `
NOT SEARCHED (${result.skippedCount}): ${result.skipped.map((item) => `${item.path} [${item.reason}]`).join(', ')}${result.skippedCount > result.skipped.length ? ', …' : ''}. The matches above say nothing about these files: read them with read_file startLine/endLine.` : ''
  const excludedNote = result.excludedFolders ? `
Folders the user excluded from search were skipped: ${result.excludedFolders.join(', ')}.` : ''
  const timeNote = result.timedOut ? `
${result.note}.` : ''
  if (result.output === 'count') return `${head}${result.hint ? `. ${result.hint}` : ''}${timeNote}${skippedNote}${excludedNote}`
  if (!result.results.length) return `${head}.${result.hint ? ` ${result.hint}` : ''}${timeNote}${skippedNote}${excludedNote}`
  const body = result.results.map((entry) => {
    if (result.output === 'files') return `${entry.path} (${entry.matches})`
    return [...(entry.before || []).map((line) => `  ${entry.path}-  ${line}`), `${entry.path}:${entry.line}: ${entry.text}`, ...(entry.after || []).map((line) => `  ${entry.path}-  ${line}`)].join('\n')
  })
  return [head, ...body, result.truncated ? `… ${result.note}` : '', skippedNote.trim(), excludedNote.trim()].filter(Boolean).join('\n')
}

module.exports = { searchFiles, formatSearch }
