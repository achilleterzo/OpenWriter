/**
 * Corrections to how tiptap writes (and reads) Markdown where the default loses or changes text:
 * opening a document and saving it must not alter what it says (tests/document-round-trip.test.cjs).
 */
import { Node } from '@tiptap/core'
import Code from '@tiptap/extension-code'
import CodeBlock from '@tiptap/extension-code-block'
import { Markdown } from '@tiptap/markdown'
import { Table } from '@tiptap/extension-table'
import { Lexer } from 'marked'

// Un BOM in testa al file, lasciato nel testo, faceva leggere il front matter come un titolo: si toglie prima di interpretare.
export const DocumentMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    const { content } = this.editor.options
    if (typeof content === 'string') this.editor.options.content = content.replace(/^\uFEFF/, '')
    this.parent?.(event)
  },
})

// Codice in linea: il delimitatore è una serie di backtick che nel testo non c'è (lo sceglie SafeMarks, vedi codeDelimiters).
export const SafeCode = Code.extend({
  addAttributes() {
    return {
      fence: { default: '`', rendered: false, parseHTML: () => '`' },
      pad: { default: '', rendered: false, parseHTML: () => '' },
    }
  },
  parseMarkdown: (token, helpers) => {
    const raw = String(token.raw || '')
    const fence = /^(`+)/.exec(raw)?.[1] || '`'
    const inner = raw.startsWith(fence) && raw.endsWith(fence) ? raw.slice(fence.length, -fence.length) : String(token.text || '')
    const padded = /^ {2}[\s\S]* {2}$/.test(inner) && inner.trim()
    const text = padded ? inner.trim() : (token.text || '')
    return helpers.applyMark('code', [{ type: 'text', text }], { fence, pad: padded ? '  ' : '' })
  },
  renderMarkdown(node, helpers) {
    const fence = node.attrs?.fence || '`'
    const pad = node.attrs?.pad || ''
    return `${fence}${pad}${helpers.renderChildren(node)}${pad}${fence}`
  },
})

export function codeDelimiters(text) {
  const used = new Set((text.match(/`+/g) || []).map((run) => run.length))
  let length = 1
  while (used.has(length)) length += 1
  // Uno spazio per parte (che la lettura toglie) se il testo comincia o finisce con un backtick, o ha già uno spazio a entrambi i capi.
  const pad = /^`|`$/.test(text) || (/^ [\s\S]* $/.test(text) && text.trim()) ? ' ' : ''
  return { fence: '`'.repeat(length), pad }
}

// Blocco di codice: il recinto è più lungo di ogni recinto contenuto, altrimenti il blocco si chiudeva a metà.
export const SafeCodeBlock = CodeBlock.extend({
  renderMarkdown(node, helpers) {
    const body = node.content ? helpers.renderChildren(node.content) : ''
    const longest = Math.max(2, ...Array.from(body.matchAll(/^ {0,3}(`{3,})/gm), (match) => match[1].length))
    const fence = '`'.repeat(longest + 1)
    return [`${fence}${node.attrs?.language || ''}`, ...(node.content ? [body] : []), fence].join('\n')
  },
})

// Nelle celle ogni `|` va protetta (anche nel codice e nelle formule), altrimenti divide la cella e il resto del testo sparisce.
const markCells = (node) => {
  if (node.type === 'paragraph') return { ...node, attrs: { ...node.attrs, inCell: true } }
  return node.content ? { ...node, content: node.content.map(markCells) } : node
}

export const SafeTable = Table.extend({
  renderMarkdown(node, helpers, context) {
    const escaped = { ...helpers, renderChildren: (...args) => helpers.renderChildren(...args).replace(/\|/g, '\\|') }
    return this.parent?.(markCells(node), escaped, context)
  },
})

// Let marked split a line, including pipes in code spans, instead of copying its GFM rules here.
const markedCellCount = (line) => {
  if (!line.includes('|')) return 1
  for (let count = 1; count <= line.length + 1; count += 1) {
    const delimiter = `|${Array.from({ length: count }, () => '---').join('|')}|`
    const token = new Lexer({ gfm: true }).lex(`${line}\n${delimiter}\nx\n`)[0]
    if (token?.type === 'table') return token.header.length
  }
  return 1
}
const DELIMITER_ROW = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/

// Keep a table raw when marked would truncate one of its rows to the header width.
export function overflowingTable(src) {
  const table = new Lexer({ gfm: true }).lex(src)[0]
  if (table?.type !== 'table') return null
  const headerCount = table.header.length
  const lines = table.raw.replace(/\n+$/, '').split('\n')
  if (!lines.slice(2).some((line) => markedCellCount(line) > headerCount)) return null
  return lines.join('\n')
}

// Una tabella così resta testo, riscritto identico.
export const RawTable = Node.create({
  name: 'rawTable',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,

  parseHTML() { return [{ tag: 'pre[data-raw-table]', preserveWhitespace: 'full' }] },
  renderHTML() { return ['pre', { 'data-raw-table': '', class: 'ow-raw-block' }, 0] },

  markdownTokenName: 'rawTable',
  markdownTokenizer: {
    name: 'rawTable',
    level: 'block',
    start: (src) => {
      const lines = src.split('\n', 2)
      return lines[0].includes('|') && DELIMITER_ROW.test(lines[1] ?? '') ? 0 : -1
    },
    tokenize(src) {
      const table = overflowingTable(src)
      if (!table) return undefined
      return { type: 'rawTable', raw: src.slice(0, table.length + 1), text: table }
    },
  },
  parseMarkdown: (token) => ({ type: 'rawTable', content: [{ type: 'text', text: token.text }] }),
  renderMarkdown: (node) => (node.content || []).map((child) => child.text || '').join(''),
})

// Testo che, a inizio riga, diventerebbe titolo, elenco, linea o tabella: si protegge con `\`.
// Su una riga che continua un paragrafo un elenco lo interrompe solo se ha del testo (e, numerato, se parte da 1).
function escapeLine(line, first) {
  const indent = /^ {0,3}/.exec(line)[0]
  const rest = line.slice(indent.length)
  const heading = /^#{1,6}(\s|$)/.test(rest)
  const bullet = (first ? /^[-+](\s|$)/ : /^[-+]\s+\S/).test(rest)
  const underline = /^(-+|=+)[ \t]*$/.test(rest) && (!first || /^---/.test(rest))
  const delimiterRow = !first && rest.includes('|') && /^[|:-][\s|:-]*$/.test(rest) && rest.includes('-')
  if (heading || bullet || underline || delimiterRow) return `${indent}\\${rest}`
  return indent + rest.replace(first ? /^(\d{1,9})([.)])(?=\s|$)/ : /^(1)([.)])(?=\s+\S)/, '$1\\$2')
}

// `raw` sono i pezzi scritti così come sono (HTML in linea): le righe che cominciano al loro interno non si toccano.
export function escapeBlockStarts(body, raw = []) {
  const spans = []
  let from = 0
  for (const piece of raw) {
    const start = body.indexOf(piece, from)
    if (start < 0) continue
    from = start + piece.length
    spans.push([start, from])
  }
  let offset = 0
  return body.split('\n').map((line, index) => {
    const start = offset
    offset += line.length + 1
    if (spans.some(([begin, end]) => start > begin && start < end)) return line
    return escapeLine(line, index === 0)
  }).join('\n')
}

// Definizioni dei link a riferimento (`[nome]: indirizzo`, anche i commenti `[//]: # (…)`): senza questo nodo sparivano dal file.
export const LinkDefinition = Node.create({
  name: 'linkDefinition',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,

  parseHTML() { return [{ tag: 'pre[data-link-definition]', preserveWhitespace: 'full' }] },
  renderHTML() { return ['pre', { 'data-link-definition': '', class: 'ow-raw-block' }, 0] },

  markdownTokenName: 'def',
  parseMarkdown(token) {
    const text = String(token.raw || '').trim()
    return text ? { type: 'linkDefinition', content: [{ type: 'text', text }] } : null
  },
  renderMarkdown: (node) => (node.content || []).map((child) => child.text || '').join(''),
})
