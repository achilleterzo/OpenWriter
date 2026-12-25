import { Extension } from '@tiptap/core'
import Heading from '@tiptap/extension-heading'
import Paragraph from '@tiptap/extension-paragraph'
import { escapeBlockStarts } from './safeWriteExtensions.js'

/**
 * Text alignment (left, center, right, justify) for paragraphs and headings.
 * Markdown has no syntax for it: it is saved in the form GitHub and many other renderers understand, an HTML block with blank lines around it,
 * so the text inside remains Markdown (bold, links...):
 *
 *     <div align="center">
 *
 *     Centered **text**
 *
 *     </div>
 *
 * `<p align="center">...</p>` and `<h2 align="right">...</h2>` (also with `style="text-align:..."`) are read too and rewritten as a `<div>` block.
 * Tags with other attributes (class, id...) are not touched: they remain raw HTML, written back identically.
 */
export const ALIGNMENTS = ['left', 'center', 'right', 'justify']
const isAlignment = (value) => ALIGNMENTS.includes(value)

const wrap = (align, body) => `<div align="${align}">\n\n${body}\n\n</div>`

// Like tiptap's Paragraph, but an aligned paragraph is written inside a <div align> block.
export const AlignedParagraph = Paragraph.extend({
  // A paragraph containing only a linked image (the badge `[![alt](img)](url)`) becomes the block image: otherwise an extra empty paragraph
  // would remain as a blank line (the linked image is a block node, see DocumentLink).
  parseMarkdown(token, helpers) {
    const only = token.tokens?.length === 1 ? token.tokens[0] : null
    if (only?.type === 'link' && only.tokens?.length === 1 && only.tokens[0].type === 'image') return helpers.parseChildren([only])
    if (only?.type === 'text' && (only.text === '\u00A0' || only.raw === '\u00A0')) return helpers.createNode('paragraph', undefined, helpers.parseInline([only]))
    return this.parent?.(token, helpers)
  },

  renderMarkdown(node, helpers) {
    if (!node) return ''
    const content = Array.isArray(node.content) ? node.content : []
    if (content.length === 0) return ''
    const rendered = helpers.renderChildren(content)
    // Inside a table cell there is no line start to protect (the "-" of an empty cell remains "-").
    const body = node.attrs?.inCell ? rendered : escapeBlockStarts(rendered, content.filter((child) => child.type === 'htmlInline').map((child) => child.attrs.html))
    return isAlignment(node.attrs?.align) ? wrap(node.attrs.align, body) : body
  },
})

export const AlignedHeading = Heading.extend({
  renderMarkdown(node, helpers) {
    if (!node.content) return ''
    const level = node.attrs?.level ? parseInt(node.attrs.level, 10) : 1
    // A heading is written on one line: keep hard breaks as <br> and protect closing hash signs so reading does not remove them.
    const text = helpers.renderChildren(node.content).replace(/ {2,}\n/g, '<br>').replace(/[ \t]*\n/g, ' ').replace(/(^|[ \t])(#+[ \t]*)$/, '$1\\$2')
    const line = `${'#'.repeat(level)} ${text}`
    return isAlignment(node.attrs?.align) ? wrap(node.attrs.align, line) : line
  },
})

// The `align` attribute on paragraphs and headings, commands and shortcuts.
export const TextAlign = Extension.create({
  name: 'textAlign',

  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        align: {
          default: null,
          parseHTML: (element) => {
            const value = element.getAttribute('data-align') || element.style.textAlign || element.getAttribute('align')
            return isAlignment(value) ? value : null
          },
          renderHTML: (attributes) => (isAlignment(attributes.align) ? { 'data-align': attributes.align, style: `text-align: ${attributes.align}` } : {}),
        },
      },
    }]
  },

  addCommands() {
    // Align paragraphs and headings touched by the selection, but not those the selection merely grazes: a triple click, for example, reaches
    // the start of the following paragraph, and a selection starting at the end of a line begins in the previous paragraph. updateAttributes included them.
    const apply = (align) => ({ state, tr, dispatch }) => {
      const { doc, selection } = state
      let changed = false
      for (const range of selection.ranges) {
        const from = range.$from.pos
        const to = range.$to.pos
        doc.nodesBetween(from, to, (node, pos) => {
          if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return true
          const start = pos + 1
          const end = pos + node.nodeSize - 1
          const touchesOnly = from !== to && (to <= start || from >= end)
          if (!touchesOnly && (node.attrs.align ?? null) !== align) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, align })
            changed = true
          }
          return false
        })
      }
      if (changed && dispatch) dispatch(tr)
      return changed
    }
    return {
      setTextAlign: (align) => (isAlignment(align) ? apply(align === 'left' ? null : align) : () => false),
      unsetTextAlign: () => apply(null),
    }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-l': () => this.editor.commands.setTextAlign('left'),
      'Mod-Shift-e': () => this.editor.commands.setTextAlign('center'),
      'Mod-Shift-r': () => this.editor.commands.setTextAlign('right'),
      'Mod-Shift-j': () => this.editor.commands.setTextAlign('justify'),
    }
  },
})

// Only `align="..."` or `style="text-align: ..."`, nothing else: otherwise the tag remains as it is (raw HTML).
const ATTRIBUTES = /^\s+(?:align=["']?(left|center|right|justify)["']?|style=["']\s*text-align:\s*(left|center|right|justify)\s*;?\s*["'])\s*$/i
const alignOf = (attributes) => {
  const match = ATTRIBUTES.exec(attributes)
  return match ? (match[1] || match[2]).toLowerCase() : null
}

const DIV = /^<div(\s[^>]*)>[ \t]*\n(?:[ \t]*\n)*([\s\S]*?)\n[ \t]*<\/div>[ \t]*(?:\n|$)/i
// Without blank lines inside: an HTML block ends at the first blank line.
const INLINE_BLOCK = /^<(p|h[1-6])(\s[^>]*)>((?:(?!\n[ \t]*\n)[\s\S])*?)<\/\1>[ \t]*(?:\n|$)/i

export const AlignedBlocks = Extension.create({
  name: 'alignedBlocks',

  markdownTokenName: 'alignedBlock',
  markdownTokenizer: {
    name: 'alignedBlock',
    level: 'block',
    start: (src) => src.search(/(?:^|\n)<(?:div|p|h[1-6])\s/i),
    tokenize(src, _tokens, lexer) {
      const offset = src.startsWith('\n') ? 1 : 0
      const text = src.slice(offset)
      const block = DIV.exec(text)
      if (block) {
        const align = alignOf(block[1])
        if (align && !/<div[\s>]/i.test(block[2])) {
          const tokens = lexer.blockTokens(block[2])
          // Paragraphs and headings only: with other content inside (lists, tables, HTML...) the block remains raw HTML, written back identically, without losing its alignment.
          if (tokens.every((token) => token.type === 'paragraph' || token.type === 'heading' || token.type === 'space')) {
            return { type: 'alignedBlock', raw: src.slice(0, offset + block[0].length), kind: 'div', align, tokens }
          }
        }
      }
      const inline = INLINE_BLOCK.exec(text)
      if (inline) {
        const align = alignOf(inline[2])
        // If the content starts with an HTML tag (e.g. <img>), written outside the opening tag it would become a separate HTML block: it remains raw.
        if (align && !/^</.test(inline[3].trim())) {
          const tag = inline[1].toLowerCase()
          return { type: 'alignedBlock', raw: src.slice(0, offset + inline[0].length), kind: tag, align, tokens: lexer.inlineTokens(inline[3].trim()) }
        }
      }
      return undefined
    },
  },

  parseMarkdown(token, helpers) {
    if (token.kind === 'div') {
      const parseBlocks = helpers.parseBlockChildren ?? helpers.parseChildren
      return parseBlocks(token.tokens || []).map((node) => (node.type === 'paragraph' || node.type === 'heading' ? { ...node, attrs: { ...node.attrs, align: token.align } } : node))
    }
    const content = helpers.parseInline(token.tokens || [])
    if (token.kind === 'p') return helpers.createNode('paragraph', { align: token.align }, content)
    return helpers.createNode('heading', { level: Number(token.kind.slice(1)), align: token.align }, content)
  },
})
