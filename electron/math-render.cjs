const katex = require('katex')

/**
 * Formule LaTeX (`$…$` nel testo, `$$…$$` in blocco) nelle esportazioni.
 * Nel HTML dell'editor sono `<span data-math-inline="$…$">` e `<pre data-math-block>$$…$$</pre>` (vedi src/lib/mathExtensions.js):
 * per il PDF e la stampa diventano MathML (lo disegna Chromium), per il DOCX immagini PNG (Word non legge KaTeX).
 * Le espressioni regolari seguono quelle di markdown-tokens.cjs e dell'editor.
 */
const MATH_INLINE = /^\$(?!\s)(?:\\.|[^$\n\\])+?(?<![\s\\])\$(?!\d)/
const MATH_BLOCK = /^\$\$(?:[ \t]*\n[\s\S]*?\n[ \t]*\$\$|[^\n]*?\$\$)[ \t]*(?:\n|$)/

const escapeHtml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const decodeHtml = (value) => String(value).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;/g, "'").replace(/&amp;/g, '&')

const inlineBody = (source) => source.replace(/^\$/, '').replace(/\$$/, '')
const blockBody = (text) => text.replace(/^\s*\$\$/, '').replace(/\$\$\s*$/, '').trim()

// Un Markdown preparato per marked: le formule (fuori dal codice) sono sostituite da segnaposto alfanumerici, che marked non tocca.
function extractMath(markdown) {
  const items = []
  const lines = String(markdown).split('\n')
  const output = []
  let fence = null
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (fence) {
      output.push(line)
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && /^ {0,3}[`~]+\s*$/.test(line)) fence = null
      continue
    }
    if (marker) { fence = marker[1]; output.push(line); continue }
    if (line.startsWith('$$')) {
      const block = MATH_BLOCK.exec(lines.slice(index).join('\n'))
      if (block) {
        items.push({ display: true, source: block[0].replace(/\s+$/, '') })
        output.push('', `owmathb${items.length - 1}x`, '')
        index += block[0].replace(/\s+$/, '').split('\n').length - 1
        continue
      }
    }
    output.push(replaceInline(line, items))
  }
  return { markdown: output.join('\n'), items }
}

function replaceInline(line, items) {
  let result = ''
  let position = 0
  while (position < line.length) {
    const char = line[position]
    if (char === '\\') { result += line.slice(position, position + 2); position += 2; continue }
    if (char === '`') {
      const run = /^`+/.exec(line.slice(position))[0]
      const close = line.indexOf(run, position + run.length)
      if (close !== -1) { result += line.slice(position, close + run.length); position = close + run.length; continue }
    }
    if (char === '$') {
      const match = MATH_INLINE.exec(line.slice(position))
      if (match) {
        items.push({ display: false, source: match[0] })
        result += `owmathi${items.length - 1}x`
        position += match[0].length
        continue
      }
    }
    result += char
    position += 1
  }
  return result
}

// Dopo marked: i segnaposto tornano formule, nella stessa forma dell'HTML dell'editor.
function restoreMath(html, items) {
  const formula = (item) => (item.display
    ? `<pre data-math-block="">${escapeHtml(item.source)}</pre>`
    : `<span data-math-inline="${escapeHtml(item.source)}">${escapeHtml(item.source)}</span>`)
  return html
    .replace(/<p>owmathb(\d+)x<\/p>/g, (all, number) => (items[number] ? formula(items[number]) : all))
    .replace(/owmathi(\d+)x/g, (all, number) => (items[number] ? formula(items[number]) : all))
}

const INLINE_FORMULA = /<span\b[^>]*\bdata-math-inline="([^"]*)"[^>]*>[\s\S]*?<\/span>/g
const BLOCK_FORMULA = /<pre\b[^>]*\bdata-math-block\b[^>]*>([\s\S]*?)<\/pre>/g

// Sostituisce ogni formula con ciò che `build({ tex, display })` restituisce (testo HTML).
function mapFormulas(html, build) {
  return String(html)
    .replace(BLOCK_FORMULA, (all, inner) => build({ tex: blockBody(decodeHtml(inner.replace(/<[^>]+>/g, ''))), display: true }))
    .replace(INLINE_FORMULA, (all, source) => build({ tex: inlineBody(decodeHtml(source)), display: false }))
}

function mathMl({ tex, display }) {
  const rendered = katex.renderToString(tex, { displayMode: display, output: 'mathml', throwOnError: false, strict: 'ignore', trust: false })
  return display ? `<div style="text-align: center; margin: 0 0 12px">${rendered}</div>` : rendered
}

// PDF e stampa: MathML.
function withMathMl(html) {
  return mapFormulas(html, mathMl)
}

// DOCX: immagini. `renderImages([{ tex, display }])` restituisce, per ognuna, { src, width, height } (px) oppure null (resta il testo).
async function withMathImages(html, renderImages) {
  const formulas = []
  const slotted = mapFormulas(html, (formula) => { formulas.push(formula); return `owmathslot${formulas.length - 1}x` })
  if (!formulas.length) return String(html)
  const images = await renderImages(formulas)
  const MAX_WIDTH = 560
  return slotted.replace(/owmathslot(\d+)x/g, (all, number) => {
    const { tex, display } = formulas[number]
    const image = images[number]
    const source = display ? `$$${tex}$$` : `$${tex}$`
    if (!image) return escapeHtml(source)
    const scale = image.width > MAX_WIDTH ? MAX_WIDTH / image.width : 1
    const tag = `<img src="${image.src}" alt="${escapeHtml(source)}" width="${Math.round(image.width * scale)}" height="${Math.round(image.height * scale)}">`
    return display ? `<p style="text-align: center">${tag}</p>` : tag
  })
}

module.exports = { inlineBody, blockBody, extractMath, restoreMath, withMathMl, withMathImages, mapFormulas }
