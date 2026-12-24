/**
 * Corrections to how tiptap writes (and reads) Markdown where the default loses or changes text:
 * opening a document and saving it must not alter what it says (tests/document-round-trip.test.cjs).
 */
import { Node, commands as coreCommands, createDocument } from '@tiptap/core'
import Code from '@tiptap/extension-code'
import CodeBlock from '@tiptap/extension-code-block'
import { Markdown } from '@tiptap/markdown'
import { Table } from '@tiptap/extension-table'
import { Lexer } from 'marked'

const originalMarkdown = new WeakMap()

// A leading BOM left in the text made the front matter read as a heading: remove it before parsing.
// Keep the original Markdown so an unedited document is written back exactly as it was read.
export const DocumentMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    const { content } = this.editor.options
    let source = null
    if (typeof content === 'string') {
      source = content.replace(/^\uFEFF/, '')
      this.editor.options.content = source
    }
    this.parent?.(event)

    const editor = this.editor
    const preserved = { source, doc: null }
    originalMarkdown.set(editor, preserved)

    const createDoc = editor.createDoc.bind(editor)
    editor.createDoc = () => {
      const doc = createDoc()
      if (!preserved.doc) preserved.doc = doc
      return doc
    }

    const getMarkdown = editor.getMarkdown?.bind(editor)
    if (getMarkdown) {
      editor.getMarkdown = () => {
        const current = originalMarkdown.get(editor)
        if (current?.source !== null && current?.doc && editor.state?.doc && editor.state.doc.eq(current.doc)) return current.source
        return getMarkdown()
      }
    }
  },
  addCommands() {
    const parentCommands = this.parent?.() ?? {}

    return {
      ...parentCommands,
      setContent: (content, options) => (props) => {
        if (typeof content !== 'string' || options?.contentType !== 'markdown' || !this.editor.markdown) {
          return (parentCommands.setContent ?? coreCommands.setContent)(content, options)(props)
        }
        const source = content.replace(/^\uFEFF/, '')
        const parsed = this.editor.markdown.parse(source)
        if (props.dispatch) {
          const parseOptions = options.parseOptions || {}
          const errorOnInvalidContent = options.errorOnInvalidContent ?? this.editor.options.enableContentCheck
          const expected = createDocument(parsed, this.editor.schema, parseOptions, { errorOnInvalidContent })
          originalMarkdown.set(this.editor, { source, doc: expected })
        }
        return coreCommands.setContent(parsed, options)(props)
      },
    }
  },
})

// Inline code: the delimiter is a run of backticks not present in the text (SafeMarks chooses it, see codeDelimiters).
export const SafeCode = Code.extend({
  addAttributes() {
    return {
      fence: { default: '`', rendered: false, parseHTML: () => '`' },
      pad: { default: '', rendered: false, parseHTML: () => '' },
      group: { default: 0, rendered: false, parseHTML: () => 0 },
    }
  },
  parseMarkdown: (token, helpers) => {
    const text = String(token.text || '')
    const { fence, pad } = codeDelimiters(text)
    return helpers.applyMark('code', [{ type: 'text', text }], { fence, pad })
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
  // CommonMark removes one space per edge only when both edges are spaces and the content is not all spaces.
  // One extra space per edge is needed in that case and when the content touches a backtick, so the delimiter stays separate.
  const allSpaces = text.length > 0 && /^ +$/.test(text)
  const pad = !allSpaces && (text.startsWith('`') || text.endsWith('`') || (text.startsWith(' ') && text.endsWith(' '))) ? ' ' : ''
  return { fence: '`'.repeat(length), pad }
}

// Code block: the fence is longer than every fence in the body, otherwise the block closes halfway.
export const SafeCodeBlock = CodeBlock.extend({
  renderMarkdown(node, helpers) {
    const body = node.content ? helpers.renderChildren(node.content) : ''
    const language = node.attrs?.language || ''
    // CommonMark forbids backticks in the info string of a backtick fence; tilde fences accept any info string.
    const marker = language.includes('`') ? '~' : '`'
    const pattern = marker === '~' ? /^ {0,3}(~{3,})/gm : /^ {0,3}(`{3,})/gm
    const longest = Math.max(2, ...Array.from(body.matchAll(pattern), (match) => match[1].length))
    const fence = marker.repeat(longest + 1)
    return [`${fence}${language}`, ...(node.content ? [body] : []), fence].join('\n')
  },
})

// In table cells every `|` must be protected (inside code and formulas too); otherwise it splits the cell and the rest of the text disappears.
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

// Count cells the way marked splits a GFM table row: unescaped pipes divide cells,
// and a leading or trailing empty cell is not a cell.
const markedCellCount = (line) => {
  let cells = 1
  let slashes = 0
  let firstPipe = -1
  let lastPipe = -1
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (char === '\\') { slashes += 1; continue }
    if (char === '|' && slashes % 2 === 0) {
      if (firstPipe === -1) firstPipe = index
      lastPipe = index
      cells += 1
    }
    slashes = 0
  }
  if (firstPipe === -1) return line.trim() ? 1 : 0
  if (!line.slice(0, firstPipe).trim()) cells -= 1
  if (cells > 0 && !line.slice(lastPipe + 1).trim()) cells -= 1
  return cells
}
const DELIMITER_ROW = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/
let tableRule = null
const currentTable = (src) => {
  if (!tableRule) tableRule = new Lexer({ gfm: true }).tokenizer.rules.block.table
  return tableRule.exec(src)
}

// Keep a table raw when marked would truncate one of its rows to the header width.
export function overflowingTable(src) {
  const table = currentTable(src)
  if (!table || !/[:|]/.test(table[2])) return null
  const headerCount = markedCellCount(table[1])
  const alignCount = table[2].replace(/^\||\| *$/g, '').split('|').length
  if (headerCount !== alignCount) return null
  const lines = table[0].replace(/\n+$/, '').split('\n')
  if (!lines.slice(2).some((line) => markedCellCount(line) > headerCount)) return null
  return lines.join('\n')
}

// Such a table remains text, written back identically.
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

// Text that at the start of a line would become a heading, list, rule or table: protect it with `\`.
// On a line continuing a paragraph, a list interrupts it only when it has text (and, if numbered, starts at 1).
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

// `raw` contains pieces written as they are (inline HTML): lines starting inside them are left untouched.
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

// Reference link definitions (`[name]: address`, including comments `[//]: # (...)`): without this node they disappeared from the file.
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
