/**
 * Una formula LaTeX come file SVG autonomo (tracciati, senza caratteri esterni né fogli di stile): si apre in qualsiasi programma di grafica.
 * L'editor disegna con KaTeX, che produce HTML e non SVG; qui si usa MathJax, che disegna direttamente in SVG.
 * Caricato solo alla prima esportazione (il pacchetto è grande).
 */
let converter = null

function load() {
  if (converter) return converter
  const { mathjax } = require('mathjax-full/js/mathjax.js')
  const { TeX } = require('mathjax-full/js/input/tex.js')
  const { SVG } = require('mathjax-full/js/output/svg.js')
  const { liteAdaptor } = require('mathjax-full/js/adaptors/liteAdaptor.js')
  const { RegisterHTMLHandler } = require('mathjax-full/js/handlers/html.js')
  const { AllPackages } = require('mathjax-full/js/input/tex/AllPackages.js')
  const adaptor = liteAdaptor()
  RegisterHTMLHandler(adaptor)
  // Una formula sbagliata è un errore, non un disegno con la scritta dell'errore.
  const tex = new TeX({ packages: AllPackages.filter((name) => !['noundefined', 'noerrors'].includes(name)), formatError: (_jax, error) => { throw error } })
  const svg = new SVG({ fontCache: 'none' })
  const document = mathjax.document('', { InputJax: tex, OutputJax: svg })
  converter = { adaptor, document }
  return converter
}

// `tex`: la formula senza i `$`. Restituisce il testo del file SVG.
function formulaToSvg(tex, { display = false, color = '#000000' } = {}) {
  const source = String(tex ?? '').trim()
  if (!source) throw new Error('The formula is empty')
  const { adaptor, document } = load()
  let node
  try {
    node = document.convert(source, { display })
  } catch (error) {
    throw new Error(String(error?.message || error).replace(/\s+/g, ' ').trim())
  }
  const markup = adaptor.innerHTML(node)
  const match = /<svg\b[\s\S]*<\/svg>/.exec(markup)
  if (!match) throw new Error('The formula could not be drawn')
  let svg = match[0]
  if (!/\sxmlns=/.test(svg.slice(0, 200))) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
  svg = svg.replace(/currentColor/g, color)
  return `<?xml version="1.0" encoding="UTF-8"?>\n${svg}\n`
}

module.exports = { formulaToSvg }
