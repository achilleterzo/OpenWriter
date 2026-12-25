/**
 * Corrections to how tiptap writes (and reads) Markdown where the default loses or changes text:
 * opening a document and saving it must not alter what it says (tests/document-round-trip.test.cjs).
 */
import { Node } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { DocAttrStep } from '@tiptap/pm/transform'
import Code from '@tiptap/extension-code'
import CodeBlock from '@tiptap/extension-code-block'
import { Markdown } from '@tiptap/markdown'
import { Table } from '@tiptap/extension-table'
import { Lexer } from 'marked'
import { markdownFragment } from './editorInsert.js'

function markdownSource(value, options) {
  return options?.contentType === 'markdown' && typeof value === 'string' ? value.replace(/^\uFEFF/, '') : null
}

// Tiptap writes every `&` as `&amp;` and escapes every `_`, which changes names such as `allow_url_include` in the file.
// Both are protected only where a reader would otherwise take them for something else: an `&` that starts an entity,
// and underscores that are not inside a word (those cannot open or close emphasis).
const ENTITY_START = /&(?=(?:#\d+|#[xX][\da-fA-F]+|[a-zA-Z][a-zA-Z\d]*);)/g
const INLINE_SYNTAX = /((?<=[\p{L}\p{N}])_+(?=[\p{L}\p{N}]))|[\\`*_[\]~]/gu

export function escapeText(text) {
  return text
    .replace(ENTITY_START, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(INLINE_SYNTAX, (match, insideWord) => insideWord ?? `\\${match}`)
}

// For the chat field, whose Markdown is a message and not a file: the recipient gets the text exactly as typed,
// without the entities and backslashes that would protect it from being read back as formatting.
export const LiteralMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    this.parent?.(event)
    this.editor.markdown.encodeTextForMarkdown = (text) => text
  },
})

// The document attribute makes a change of spelling alone visible to update listeners,
// the saved-document comparison and undo, even when the blocks are identical.
export const DocumentMarkdown = Markdown.extend({
  addGlobalAttributes() {
    return [{ types: ['doc'], attributes: { markdownSource: { default: null, rendered: false } } }]
  },

  onBeforeCreate(event) {
    const { editor } = this
    const source = markdownSource(editor.options.content, editor.options)
    if (source !== null) editor.options.content = source
    this.parent(event)
    // The library offers no option for this. Code is written literally, as it does by default.
    const manager = editor.markdown
    const encode = manager.encodeTextForMarkdown.bind(manager)
    manager.encodeTextForMarkdown = (text, node, parentNode) => {
      const inCode = manager.codeTypes.has(parentNode?.type) || (node.marks || []).some((mark) => manager.codeTypes.has(mark.type ?? mark))
      return inCode ? encode(text, node, parentNode) : escapeText(text)
    }
    if (source !== null) {
      // The parent leaves a blank document as a string for the browser to parse.
      const parsed = typeof editor.options.content === 'string' ? editor.schema.topNodeType.createAndFill().toJSON() : editor.options.content
      editor.options.content = { ...parsed, attrs: { ...parsed.attrs, markdownSource: source } }
    }

    const serialize = editor.getMarkdown
    editor.getMarkdown = () => editor.state.doc.attrs.markdownSource ?? serialize()
  },

  addCommands() {
    const parent = this.parent()
    return {
      ...parent,
      setContent: (value, options) => (props) => {
        const source = markdownSource(value, options)
        const ok = parent.setContent(source ?? value, options)(props)
        if (ok && props.dispatch) props.tr.setDocAttribute('markdownSource', source)
        return ok
      },
      insertContentAt: (range, value, options) => (props) => {
        const whole = range.from === 0 && range.to === props.tr.doc.content.size
        const source = whole ? markdownSource(value, options) : null
        const content = source === null ? value : markdownFragment(this.editor, source) ?? source
        const ok = parent.insertContentAt(range, content, options)(props)
        if (ok && whole && props.dispatch) props.tr.setDocAttribute('markdownSource', source)
        return ok
      },
    }
  },

  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(transactions, before, after) {
        // Clear stale source in the same history entry as a visual edit.
        if (after.doc.attrs.markdownSource === null || before.doc.content.eq(after.doc.content)) return
        if (transactions.some(tr => tr.steps.some(step => step instanceof DocAttrStep && step.attr === 'markdownSource'))) return
        return after.tr.setDocAttribute('markdownSource', null)
      },
    })]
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
    const padded = token.raw === fence + ' ' + text + ' ' + fence
    return helpers.applyMark('code', [{ type: 'text', text }], { fence, pad: padded ? ' ' : pad })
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

// Tables are written here: Tiptap's writer collapses every run of whitespace in a cell, which changes link and image targets,
// titles, formulas, HTML attributes and non-breaking spaces.
const markCells = (node) => {
  if (node.type === 'paragraph') return { ...node, attrs: { ...node.attrs, inCell: true } }
  return node.content ? { ...node, content: node.content.map(markCells) } : node
}

// A cell is one line: hard breaks become `<br>`, and every `|` is protected (inside code and formulas too), otherwise it splits
// the cell and the rest of the text disappears.
function cellMarkdown(cell, helpers) {
  const blocks = cell.content || []
  const text = blocks.length > 1 ? blocks.map((block) => helpers.renderChildren(block)).join('\n') : helpers.renderChildren(blocks)
  return text.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '').replace(/[ \t]*\r?\n[ \t]*/g, '<br>').replace(/\|/g, '\\|')
}

const ALIGNMENT_COLONS = { left: [':', ''], right: ['', ':'], center: [':', ':'] }

export const SafeTable = Table.extend({
  renderMarkdown(node, helpers) {
    const rows = (markCells(node).content || []).map((row) => (row.content || []).map((cell) => (
      { header: cell.type === 'tableHeader', align: cell.attrs?.align, text: cellMarkdown(cell, helpers) }
    )))
    const columns = Math.max(0, ...rows.map((row) => row.length))
    if (!columns) return ''
    const indexes = Array.from({ length: columns }, (_, index) => index)
    const widths = indexes.map((index) => rows.reduce((width, row) => Math.max(width, row[index]?.text.length || 0), 3))
    const line = (cells) => `| ${cells.join(' | ')} |`
    const textLine = (row) => line(indexes.map((index) => (row[index]?.text || '').padEnd(widths[index])))
    const delimiters = indexes.map((index) => {
      const [start, end] = ALIGNMENT_COLONS[rows.find((row) => row[index]?.align)?.[index].align] || ['', '']
      return `${start}${'-'.repeat(widths[index])}${end}`
    })
    // Markdown requires a header row: a table without one gets an empty header.
    const hasHeader = rows[0].some((cell) => cell.header)
    return [textLine(hasHeader ? rows[0] : []), line(delimiters), ...rows.slice(hasHeader ? 1 : 0).map(textLine)].join('\n')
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
