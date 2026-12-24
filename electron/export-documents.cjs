const fs = require('node:fs')
const path = require('node:path')
const { Marked } = require('marked')
const { embedImages } = require('./markdown-embed.cjs')
const { extractMath, restoreMath } = require('./math-render.cjs')

/**
 * Esporta in un solo PDF o DOCX più documenti Markdown del progetto, nell'ordine dato (strumento `export_documents` dell'assistente).
 * Ogni file parte da una pagina nuova (se non si chiede altrimenti); le immagini si incorporano; il file creato non sovrascrive mai uno esistente.
 * `resolvePath(relativo)` risolve dentro il progetto (con i suoi divieti); `renderPdf(html, file)` e `renderDocx(html, titolo)` fanno la conversione.
 */
const MAX_FILES = 60
const MAX_TOTAL_CHARS = 5000000
const SOURCE_EXTENSIONS = new Set(['.md', '.markdown', '.txt'])
// Come nell'editor: un front matter (--- … ---) all'inizio del file non fa parte del testo.
const FRONT_MATTER = /^---[ \t]*\r?\n((?:[^\n]*\n)*?)(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/
const FRONT_MATTER_BODY = /^\s*(#|[\w"'.-][^:\n]*:)/

const escapeHtml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function withoutFrontMatter(text) {
  const match = FRONT_MATTER.exec(text)
  return match && FRONT_MATTER_BODY.test(match[1]) ? text.slice(match[0].length) : text
}

// L'HTML finisce in una pagina di stampa o in un DOCX: niente script, riquadri incorporati né gestori di eventi, che un documento Markdown può portare con sé.
function cleanHtml(html) {
  return html
    .replace(/<(script|iframe|object|embed|style|link|meta|base|form)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/<(?:script|iframe|object|embed|style|link|meta|base|form)\b[^>]*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2')
}

function createDocumentExporter({ resolvePath, renderPdf, renderDocx }) {
  const marked = new Marked({ gfm: true, async: false })

  async function exportDocuments({ files, output, absoluteOutput = null, title = '', toc = false, tocTitle = 'Contents', pageBreaks = true } = {}) {
    const list = (Array.isArray(files) ? files : []).map((file) => String(file ?? '').trim()).filter(Boolean)
    if (!list.length) throw new Error('Give at least one file to include')
    if (list.length > MAX_FILES) throw new Error(`Too many files (at most ${MAX_FILES})`)
    // `absoluteOutput`: il file l'ha scelto l'utente con la finestra di salvataggio (che chiede conferma se esiste già); altrimenti lo sceglie l'assistente: dentro il progetto, mai sovrascrivendo.
    const requested = String(absoluteOutput ?? output ?? '').trim()
    const extension = path.extname(requested).toLowerCase()
    if (!requested || !['.pdf', '.docx'].includes(extension)) throw new Error('The output file must end in .pdf or .docx')
    const target = absoluteOutput ? { target: path.resolve(requested), relative: path.resolve(requested) } : resolvePath(requested)
    if (!absoluteOutput && fs.existsSync(target.target)) throw new Error('A file with this name already exists: choose another name')

    const parts = []
    const report = { files: [], embeddedImages: 0, missingImages: [] }
    let total = 0
    for (const file of list) {
      const source = resolvePath(file)
      if (!SOURCE_EXTENSIONS.has(path.extname(source.target).toLowerCase())) throw new Error(`Only Markdown or text files can be included: ${file}`)
      let text
      try { text = fs.readFileSync(source.target, 'utf8') } catch { throw new Error(`File not found: ${file}`) }
      total += text.length
      if (total > MAX_TOTAL_CHARS) throw new Error('The documents are too long to be put together')
      const embedded = embedImages(withoutFrontMatter(text), source.target)
      report.embeddedImages += embedded.embedded
      report.missingImages.push(...embedded.missing.map((image) => `${file}: ${image}`))
      // Le formule escono dal Markdown prima di marked (che ne cambierebbe `_` e `*`) e tornano dopo, per essere disegnate in PDF e DOCX.
      const math = extractMath(embedded.markdown)
      parts.push(restoreMath(cleanHtml(marked.parse(math.markdown)), math.items))
      report.files.push(source.relative)
    }

    const heading = String(title ?? '').trim() ? `<h1>${escapeHtml(String(title).trim())}</h1>` : ''
    // L'interruzione di pagina è un blocco vuoto con `page-break-after`: lo capiscono sia la stampa in PDF sia html-to-docx (che non conosce `page-break-before`).
    const pageBreak = '<div class="page-break" style="page-break-after: always; break-after: page"></div>'
    // L'indice: i titoli (livelli 1-3) di tutti i documenti, ognuno con un collegamento al suo punto. Senza numeri di pagina: la stampa in PDF non li conosce.
    const entries = []
    const anchored = toc ? parts.map((html, index) => html.replace(/<h([1-3])>([\s\S]*?)<\/h\1>/g, (all, level, inner) => {
      const label = inner.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim()
      if (!label) return all
      const id = `toc-${index}-${entries.length}`
      entries.push({ level: Number(level), label, id })
      return `<h${level} id="${id}">${inner}</h${level}>`
    })) : parts
    const base = Math.min(...entries.map((entry) => entry.level), 3)
    const contents = entries.length ? `<h1>${escapeHtml(tocTitle)}</h1>\n${entries.map((entry) => `<p style="margin-left: ${(entry.level - base) * 18}px"><a href="#${entry.id}">${escapeHtml(entry.label)}</a></p>`).join('\n')}` : ''
    const blocks = [...(heading ? [heading] : []), ...(contents ? [contents] : []), ...anchored.map((html) => `<div>${html}</div>`)]
    const body = blocks.join(pageBreaks ? pageBreak : '\n')
    fs.mkdirSync(path.dirname(target.target), { recursive: true })
    if (extension === '.pdf') await renderPdf(body, target.target)
    else fs.writeFileSync(target.target, await renderDocx(body, String(title ?? '').trim() || path.basename(requested, extension)), { flag: absoluteOutput ? 'w' : 'wx' })
    return { path: target.relative, absolute: target.target, tocEntries: entries.length, ...report }
  }

  return { exportDocuments }
}

module.exports = { createDocumentExporter, cleanHtml, withoutFrontMatter }
