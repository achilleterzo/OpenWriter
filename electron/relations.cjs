const fs = require('node:fs')
const path = require('node:path')

/**
 * Le relazioni esplicite tra i documenti di un progetto: i link Markdown che un documento scrive, quelli che altri scrivono verso di lui, e tra le
 * decisioni ciò che dichiarano ("superata da", "sostituisce", "si basa su"). Niente viene indovinato. Sono dati derivati, ricavati dai file quando
 * servono (ogni file si rilegge solo se è cambiato): non dipendono dall'indice di ricerca, che può essere spento.
 */
const DOCUMENT = /\.(md|markdown|txt)$/i
const SKIPPED = new Set(['.ow', '.git', 'node_modules'])
const MAX_DOCUMENTS = 5000
const MAX_FILE_BYTES = 1024 * 1024
const MAX_LINKS_PER_DOCUMENT = 500
const MAX_CACHED = 20000

// Le parole che, scritte subito prima di un link, dicono di che relazione si tratta.
const KINDS = [
  ['superseded-by', /(superseded\s+by|replaced\s+by|superat[ao]\s+da|sostituit[ao]\s+da)/gi],
  ['supersedes', /(supersedes|replaces|sostituisce|supera)(?![\p{L}])/giu],
  ['builds-on', /(builds?\s+on|based\s+on|si\s+basa\s+su|basat[ao]\s+su)/gi],
  ['amends', /(amends|emenda)(?![\p{L}])/giu],
  ['applies', /(applies|applica)(?![\p{L}])/giu],
  ['exception-to', /(exception\s+to|eccezione\s+a[l]?)(?![\p{L}])/giu],
]
// Ciò che può stare tra la parola e il link: punteggiatura, "ADR", numeri di decisione, congiunzioni (dopo aver tolto gli altri link).
const BETWEEN = /^(?:[\s:*_,;.&()[\]·–—-]|(?:and|e|ed|the|la|il|adr|decision|decisione)(?![\p{L}])|\d+)*$/iu

function kindBefore(prefix) {
  let best = null
  for (const [kind, pattern] of KINDS) {
    for (const match of prefix.matchAll(pattern)) {
      const rest = prefix.slice(match.index + match[0].length).replace(/\[[^\]]*\]\([^)]*\)/g, ' ')
      if (BETWEEN.test(rest) && (!best || match.index > best.index)) best = { kind, index: match.index }
    }
  }
  return best ? best.kind : 'link'
}

/**
 * I link di un testo Markdown: [{ target, kind, line }], con `target` come è scritto. Il codice (blocchi e righe tra apici) e le immagini non contano.
 * Una decisione citata solo per numero ("Superseded by ADR 0012") dà { number, kind, line }.
 */
function parseLinks(text) {
  const links = []
  let fence = null
  const lines = String(text).split(/\r?\n/)
  for (let index = 0; index < lines.length && links.length < MAX_LINKS_PER_DOCUMENT; index += 1) {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(lines[index])
    if (mark) { if (!fence) fence = mark[1][0]; else if (mark[1][0] === fence) fence = null; continue }
    if (fence) continue
    const line = lines[index].replace(/`[^`]*`/g, ' ')
    const add = (target, at) => links.push({ target, kind: kindBefore(line.slice(0, at)), line: index + 1 })
    let found = false
    for (const match of line.matchAll(/(!?)\[(?:[^\]\\]|\\.)*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+["'][^)]*)?\)/g)) {
      if (match[1]) continue
      found = true
      add(match[2].replace(/^<|>$/g, ''), match.index)
    }
    const definition = /^\s{0,3}\[(?!\^)[^\]]+\]:\s*(<[^>]*>|\S+)/.exec(line)
    if (definition) { found = true; add(definition[1].replace(/^<|>$/g, ''), 0) }
    if (found) continue
    const numbered = /(superseded\s+by|supersedes|superat[ao]\s+da|sostituit[ao]\s+da|sostituisce)[\s:*_]*(?:adr|decision)?[\s:#-]*(\d{1,5})(?![\d.-])/i.exec(line)
    if (numbered) links.push({ number: Number(numbered[2]), kind: kindBefore(line.slice(0, numbered.index + numbered[1].length)), line: index + 1 })
  }
  return links
}

const fold = (value) => (process.platform === 'win32' ? value.toLowerCase() : value)

// L'indirizzo di un link, visto da un documento: il percorso relativo alla radice del progetto, o null (web, ancora della stessa pagina, fuori progetto).
function resolveTarget(from, target) {
  if (/^[a-z][a-z0-9+.-]+:/i.test(target) || target.startsWith('//')) return null
  let clean = target.split('#')[0].split('?')[0]
  try { clean = decodeURIComponent(clean) } catch { /* un % che non è una codifica */ }
  clean = clean.replace(/\\/g, '/')
  if (!clean) return null
  const joined = path.posix.normalize(clean.startsWith('/') ? clean.slice(1) : path.posix.join(path.posix.dirname(from), clean))
  return joined === '..' || joined.startsWith('../') || joined === '.' ? null : joined.replace(/\/$/, '')
}

function listDocuments(root, excluded) {
  const skipped = excluded.map(fold)
  const documents = []
  const pending = ['']
  while (pending.length && documents.length < MAX_DOCUMENTS) {
    const folder = pending.shift()
    let entries = []
    try { entries = fs.readdirSync(path.join(root, folder), { withFileTypes: true }) } catch { continue }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const relative = folder ? `${folder}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        const name = fold(relative)
        if (!SKIPPED.has(entry.name) && !entry.name.startsWith('.') && !skipped.some((item) => item === '' || name === item)) pending.push(relative)
      } else if (entry.isFile() && DOCUMENT.test(entry.name) && !skipped.includes('')) documents.push(relative)
    }
  }
  return documents
}

const cache = new Map() // file assoluto → { mtimeMs, size, links }
function linksOf(root, relative) {
  const file = path.join(root, relative)
  try {
    const stats = fs.statSync(file)
    if (!stats.isFile() || stats.size > MAX_FILE_BYTES) return []
    const known = cache.get(file)
    if (known && known.mtimeMs === stats.mtimeMs && known.size === stats.size) return known.links
    const links = parseLinks(fs.readFileSync(file, 'utf8'))
    if (cache.size >= MAX_CACHED) cache.clear()
    cache.set(file, { mtimeMs: stats.mtimeMs, size: stats.size, links })
    return links
  } catch { return [] }
}

// Il file a cui porta un link di `from`: per numero, il documento della stessa cartella che comincia con quel numero.
function targetOf(from, link, documents) {
  if (link.target !== undefined) return resolveTarget(from, link.target)
  const folder = path.posix.dirname(from)
  return documents.find((file) => path.posix.dirname(file) === folder && Number(/^(?:adr[-_ ]?)?(\d+)/i.exec(path.posix.basename(file))?.[1] ?? NaN) === link.number) || null
}

/**
 * Le relazioni di un file del progetto (`relative`, con `/`): { path, exists, links, backlinks, memories, truncated }.
 * `links` sono quelle che scrive lui, `backlinks` quelle che scrivono gli altri; `excluded` le cartelle da non guardare; `memories` le voci di memoria.
 */
function relationsOf(root, relative, { excluded = [], memories = [] } = {}) {
  const wanted = fold(relative)
  const documents = listDocuments(root, excluded)
  const exists = fs.existsSync(path.join(root, relative))
  const unique = (items) => [...new Map(items.map((item) => [`${item.kind} ${fold(item.path)}`, item])).values()]
  const links = []
  if (exists && DOCUMENT.test(relative)) {
    for (const link of linksOf(root, relative)) {
      const target = targetOf(relative, link, documents)
      if (!target || fold(target) === wanted) continue
      const missing = !fs.existsSync(path.join(root, target))
      links.push({ path: target, kind: link.kind, line: link.line, ...(missing ? { missing } : {}) })
    }
  }
  const backlinks = []
  for (const document of documents) {
    if (fold(document) === wanted) continue
    for (const link of linksOf(root, document)) {
      const target = targetOf(document, link, documents)
      if (target && fold(target) === wanted) backlinks.push({ path: document, kind: link.kind, line: link.line })
    }
  }
  return {
    path: relative,
    exists,
    links: unique(links),
    backlinks: unique(backlinks),
    memories: memories.filter((entry) => (!entry.status || entry.status === 'superseded') && (entry.files || []).some((file) => fold(String(file).replace(/\\/g, '/')) === wanted)),
    truncated: documents.length >= MAX_DOCUMENTS,
  }
}

const OUT = { link: 'links to', supersedes: 'supersedes', 'superseded-by': 'is superseded by', 'builds-on': 'builds on', amends: 'amends', applies: 'applies', 'exception-to': 'is an exception to' }
const IN = { link: 'links here', supersedes: 'supersedes it', 'superseded-by': 'says it is superseded by this document', 'builds-on': 'builds on it', amends: 'amends it', applies: 'applies it', 'exception-to': 'is an exception to it' }

// Il testo che legge un assistente.
function formatRelations({ path: file, exists, links, backlinks, memories, truncated }) {
  if (!exists && !backlinks.length && !memories.length) return `“${file}” is not a file of this project, and nothing refers to it.`
  const lines = [`Explicit relations of ${file}${exists ? '' : ' (the file does not exist: these are references to fix)'}:`]
  if (links.length) lines.push('', 'What it refers to:', ...links.map((item) => `- ${OUT[item.kind]} ${item.path} (line ${item.line})${item.missing ? ' — MISSING: broken link' : ''}`))
  if (backlinks.length) lines.push('', 'What refers to it:', ...backlinks.map((item) => `- ${item.path}:${item.line} ${IN[item.kind]}`))
  if (memories.length) {
    lines.push('', 'Memory entries linked to it:', ...memories.map((entry) => `- [${entry.id}] ${entry.status === 'superseded' ? 'SUPERSEDED, ' : ''}${entry.author}: ${entry.title ? `${entry.title} — ` : ''}${String(entry.text).replace(/\s+/g, ' ').slice(0, 300)}`))
  }
  if (!links.length && !backlinks.length && !memories.length) lines.push('', 'None: no link to or from it and no memory entry.')
  if (truncated) lines.push('', 'The project has too many documents: not all of them were examined.')
  return lines.join('\n')
}

module.exports = { parseLinks, resolveTarget, relationsOf, formatRelations }
