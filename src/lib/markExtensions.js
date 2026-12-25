import { Extension } from '@tiptap/core'
import Italic from '@tiptap/extension-italic'
import { codeDelimiters } from './safeWriteExtensions.js'

/**
 * Safe writing of marks (bold, italic, strikethrough...) in Markdown.
 * Tiptap's serializer writes marks with fixed delimiters, and a space inside a mark next to the closing delimiter
 * (`***text. ***`) does not close it under CommonMark: on reopening, the document showed literal asterisks, and every save kept the damage.
 * This often happens in documents converted from Word, where the space before a line break has the same bold mark as the text.
 * Before writing, spaces at the edges of a formatted run lose the marks their neighbour does not have: a space between two bold words stays bold,
 * while one at the end of the run (or before a line break) does not.
 */
const sameMarks = (left, right) => JSON.stringify(left || []) === JSON.stringify(right || [])
const markKey = (mark) => JSON.stringify([mark.type, mark.attrs || null])

function intersect(marks, ...neighbours) {
  const sets = neighbours.map((node) => new Set(((node && node.type === 'text' && node.marks) || []).map(markKey)))
  return (marks || []).filter((mark) => sets.every((set) => set.has(markKey(mark))))
}

function normalizeInline(content) {
  // 1. Each text node is split into leading space, body and trailing space.
  const parts = []
  for (const node of content) {
    if (node.type !== 'text' || !node.marks?.length || !node.text) { parts.push({ node, edge: false }); continue }
    // Code spans use their edge spaces as content. CommonMark removes one padding
    // space while reading a span such as `` `  a  ` ``, so dropping the code mark
    // here would move those spaces outside the span and lose them on the next save.
    if (node.marks.some((mark) => mark.type === 'code')) { parts.push({ node, edge: false }); continue }
    const lead = /^\s*/.exec(node.text)[0]
    const trail = /\s*$/.exec(node.text)[0]
    const core = node.text.slice(lead.length, node.text.length - trail.length)
    if (!core) { parts.push({ node, edge: true, both: true }); continue }
    if (lead) parts.push({ node: { ...node, text: lead }, edge: true, side: 'lead' })
    parts.push({ node: { ...node, text: core }, edge: false })
    if (trail) parts.push({ node: { ...node, text: trail }, edge: true, side: 'trail' })
  }
  // 2. Edge spaces keep only the marks that the neighbour on the outer side also has.
  const result = parts.map((part, index) => {
    if (!part.edge) return part.node
    const previous = parts[index - 1]?.node
    const next = parts[index + 1]?.node
    const marks = part.both ? intersect(part.node.marks, previous, next) : part.side === 'lead' ? intersect(part.node.marks, previous) : intersect(part.node.marks, next)
    return { ...part.node, marks: marks.length ? marks : undefined }
  })
  // 3. Adjacent text nodes with the same marks become one.
  const merged = []
  for (const node of result) {
    const last = merged[merged.length - 1]
    if (last && last.type === 'text' && node.type === 'text' && sameMarks(last.marks, node.marks)) last.text += node.text
    else merged.push({ ...node })
  }
  const clean = merged.map((node) => (node.marks === undefined ? (({ marks, ...rest }) => rest)(node) : node))
  return chooseCodeDelimiters(chooseItalicDelimiters(clean))
}

// An inline code run uses as delimiter a series of backticks it does not contain (see safeWriteExtensions.js).
const nonCodeMarkKey = (node) => JSON.stringify((node.marks || []).filter((mark) => mark.type !== 'code').map(markKey))

function chooseCodeDelimiters(nodes) {
  const result = nodes.map((node) => ({ ...node }))
  const isCode = (node) => node?.type === 'text' && Boolean(node.marks?.some((mark) => mark.type === 'code'))
  for (let start = 0; start < result.length; start += 1) {
    if (!isCode(result[start])) continue
    const context = nonCodeMarkKey(result[start])
    let end = start + 1
    while (isCode(result[end]) && nonCodeMarkKey(result[end]) === context) end += 1
    const run = result.slice(start, end)
    const attrs = codeDelimiters(run.map((node) => node.text).join(''))
    if (run.every(node => node.marks.some(mark => mark.type === 'code' && mark.attrs?.pad))) attrs.pad = ' '
    for (const node of run) node.marks = node.marks.map((mark) => (mark.type === 'code'
      ? { ...mark, attrs: { ...mark.attrs, ...attrs, group: start } }
      : mark))
    start = end - 1
  }
  return result
}

const isCodeText = (node) => node?.type === 'text' && typeof node.text === 'string' && Boolean(node.marks?.some((mark) => mark.type === 'code'))

function mapCodeText(node, transform) {
  if (!node || typeof node !== 'object') return node
  if (isCodeText(node)) return { ...node, text: transform(node.text) }
  if (!Array.isArray(node.content)) return node
  return { ...node, content: node.content.map((child) => mapCodeText(child, transform)) }
}

// Tiptap moves leading and trailing whitespace outside a mark, and table cells collapse whitespace.
// Inline code whitespace is content, so it travels through serialisation as sentinel characters and is restored at the end.
const SENTINEL = '\uE000'
const ESCAPED_SENTINEL = `${SENTINEL}s;`

function mapStrings(node, transform) {
  if (typeof node === 'string') return transform(node)
  if (Array.isArray(node)) return node.map((item) => mapStrings(item, transform))
  if (!node || typeof node !== 'object') return node
  const result = {}
  for (const [key, value] of Object.entries(node)) result[key] = mapStrings(value, transform)
  return result
}

function protectCodeWhitespace(json) {
  const escaped = mapStrings(json, (text) => text.replace(/\uE000/g, ESCAPED_SENTINEL))
  const encoded = mapCodeText(escaped, (text) => text.replace(/\s/g, (char) => `${SENTINEL}${char.codePointAt(0).toString(16)};`))
  const pattern = /\uE000(s|[0-9a-f]+);/g
  return {
    json: encoded,
    restore: (markdown) => markdown.replace(pattern, (_, token) => (token === 's' ? SENTINEL : String.fromCodePoint(parseInt(token, 16)))),
  }
}

const hasMark = (node, type) => Boolean(node.marks?.some((mark) => mark.type === type))

// Italic that covers bold only in part (`***a**.**"***`) is no longer readable with asterisks: the three adjacent markers do not resolve and remain
// literal asterisks. In that case the italic run uses `_` (`_**a**.**"**_`), which always reads correctly; otherwise it stays `*`, as before.
function chooseItalicDelimiters(nodes) {
  const result = nodes.map((node) => ({ ...node }))
  let start = 0
  const closeRun = (end) => {
    const run = result.slice(start, end).filter((node) => node.type === 'text' && hasMark(node, 'italic'))
    if (!run.length) return
    const bold = run.filter((node) => hasMark(node, 'bold')).length
    if (bold === 0 || bold === run.length) return
    for (const node of run) node.marks = node.marks.map((mark) => (mark.type === 'italic' ? { ...mark, attrs: { ...(mark.attrs || {}), delimiter: '_' } } : mark))
  }
  // Italic runs are sequences of adjacent text nodes; a line break or another node interrupts them.
  for (let index = 0; index <= result.length; index += 1) {
    const node = result[index]
    if (!node || node.type !== 'text' || !hasMark(node, 'italic')) {
      closeRun(index)
      start = index + 1
    }
  }
  return result
}

function normalize(node) {
  if (!node || typeof node !== 'object') return node
  if (!Array.isArray(node.content)) return node
  const children = node.content.map(normalize)
  return { ...node, content: children.some((child) => child.type === 'text') ? normalizeInline(children) : children }
}

// Wrap the editor's Markdown serializer (once only).
function wrapSerializer(editor) {
  const manager = editor.markdown
  if (!manager || manager.__safeMarks) return
  // A document made only of &nbsp; is content, not an empty document. Tiptap's
  // default check strips &nbsp; and NBSP, which erased such documents on save.
  manager.isEmptyOutput = (markdown) => typeof markdown !== 'string' || /^[\t\n\r ]*$/.test(markdown)
  const serialize = manager.serialize.bind(manager)
  manager.serialize = (json, ...rest) => {
    const protectedDoc = protectCodeWhitespace(normalize(json))
    return protectedDoc.restore(serialize(protectedDoc.json, ...rest))
  }
  manager.__safeMarks = true
}

// Register after the Markdown extension: it creates `editor.markdown` in onBeforeCreate.
export const SafeMarks = Extension.create({
  name: 'safeMarks',
  onBeforeCreate() { wrapSerializer(this.editor) },
  onCreate() { wrapSerializer(this.editor) },
})

// Italic with the delimiter chosen during serialisation (the `delimiter` attribute is for the serializer only: it does not enter the document or HTML).
export const MarkdownItalic = Italic.extend({
  addAttributes() {
    return { delimiter: { default: '*', rendered: false, parseHTML: () => '*' } }
  },
  renderMarkdown: (node, helpers) => {
    const delimiter = node.attrs?.delimiter === '_' ? '_' : '*'
    return `${delimiter}${helpers.renderChildren(node)}${delimiter}`
  },
})
