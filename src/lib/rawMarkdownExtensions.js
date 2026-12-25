import { Node } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { Lexer } from 'marked'

/**
 * Parts of Markdown that the editor cannot represent but that must not be lost or altered on save:
 * YAML front matter at the top of the file, block HTML and inline HTML tags. They remain raw text, written back identically.
 */
const rawText = (node) => (node.content || []).map((child) => child.text || '').join('')

// A `---` ... `---` block at the start of the document. The first line must look like YAML (key: value or comment),
// so a leading `---` followed by another `---` later remains a horizontal rule.
const FRONT_MATTER = /^---[ \t]*\r?\n((?:[^\n]*\n)*?)(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/

export const FrontMatter = Node.create({
  name: 'frontMatter',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  isolating: true,

  parseHTML() { return [{ tag: 'pre[data-front-matter]', preserveWhitespace: 'full' }] },
  renderHTML() { return ['pre', { 'data-front-matter': '', class: 'ow-raw-block' }, 0] },

  markdownTokenName: 'frontMatter',
  markdownTokenizer: {
    name: 'frontMatter',
    level: 'block',
    start: (src) => (src.startsWith('---') ? 0 : -1),
    tokenize(src, tokens) {
      if (tokens.length) return undefined
      const match = FRONT_MATTER.exec(src)
      if (!match || !/^\s*(#|[\w"'.-][^:\n]*:)/.test(match[1])) return undefined
      return { type: 'frontMatter', raw: match[0], text: match[1].replace(/\r?\n$/, '') }
    },
  },
  parseMarkdown: (token) => ({ type: 'frontMatter', content: token.text ? [{ type: 'text', text: token.text }] : [] }),
  renderMarkdown: (node) => `---\n${rawText(node)}\n---`,
})

// HTML anchors (`<a id="name"></a>`, also `name=`): they only serve as targets for `#name` links. They are "pure anchors" when the HTML block consists only of them.
// They are shown not as code but as a faint `#name` label; the original text is written back identically.
const ANCHOR_SOURCE = '<a\\s+(?:id|name)\\s*=\\s*"([^"]+)"\\s*>\\s*</a>'
const ONLY_ANCHORS = new RegExp(`^(?:${ANCHOR_SOURCE}\\s*)+$`)
const ANCHOR_PAIR = new RegExp(`^${ANCHOR_SOURCE}$`)
const anchorNames = (raw) => Array.from(String(raw).matchAll(new RegExp(ANCHOR_SOURCE, 'g')), (match) => match[1])

// Anchor names in a text (`<a id="a"></a>\n<a name="b"></a>` -> ['a', 'b']) and the text that writes them back: one per line.
export const anchorIds = (raw) => anchorNames(raw)
export const anchorRaw = (ids) => ids.map((id) => `<a id="${id}"></a>`).join('\n')
export const isAnchorHtml = (html) => ANCHOR_PAIR.test(String(html || ''))
// "Anchor on the title!" -> "anchor-on-the-title": lowercase, without accents, the rest in hyphens.
export const slugify = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')

// All anchors in the document, in order: { id, pos, kind: 'block' | 'inline', text }. `text` is what they refer to: the block following the anchors, or the one containing them.
export function collectAnchors(doc) {
  const found = []
  const following = (index, parent) => {
    for (let next = index + 1; next < parent.childCount; next += 1) {
      const sibling = parent.child(next)
      if (sibling.type.name !== 'htmlAnchor' && sibling.textContent.trim()) return sibling.textContent.trim()
    }
    return ''
  }
  doc.descendants((node, pos, parent, index) => {
    if (node.type.name === 'htmlAnchor') {
      const text = following(index, parent)
      for (const id of anchorNames(node.attrs.raw)) found.push({ id, pos, kind: 'block', text })
    } else if (node.type.name === 'htmlInline' && ANCHOR_PAIR.test(node.attrs.html)) {
      found.push({ id: ANCHOR_PAIR.exec(node.attrs.html)[1], pos, kind: 'inline', text: parent.textContent.replace(/\s+/g, ' ').trim() })
    }
    return true
  })
  return found
}

export const HtmlAnchor = Node.create({
  name: 'htmlAnchor',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return { raw: { default: '', parseHTML: (element) => element.getAttribute('data-html-anchor') || '' } }
  },
  parseHTML() { return [{ tag: 'div[data-html-anchor]' }] },
  addCommands() {
    return {
      // Insert an anchor before the cursor's block, with a name derived from its text (unique in the document), and select it: the mobile bar lets the user change it.
      insertAnchor: () => ({ state, tr, dispatch }) => {
        const { selection, doc, schema } = state
        const type = schema.nodes.htmlAnchor
        if (!type) return false
        const top = selection.$from.depth ? selection.$from.before(1) : selection.from
        const block = doc.nodeAt(top)
        const used = new Set(collectAnchors(doc).map((item) => item.id))
        const base = slugify(block?.type.name === 'htmlAnchor' ? '' : block?.textContent) || 'ancora'
        let id = base
        for (let number = 2; used.has(id); number += 1) id = `${base}-${number}`
        if (dispatch) {
          tr.insert(top, type.create({ raw: anchorRaw([id]) }))
          tr.setSelection(NodeSelection.create(tr.doc, top)).scrollIntoView()
          dispatch(tr)
        }
        return true
      },
    }
  },
  // Only the icon (drawn by CSS); names are read in the tooltip and, with the anchor selected, in the mobile bar.
  renderHTML({ node }) {
    const label = anchorNames(node.attrs.raw).map((name) => `#${name}`).join(' ')
    return ['div', { 'data-html-anchor': node.attrs.raw, class: 'ow-anchor', title: label, 'aria-label': label }]
  },
  // A line made only of anchors is NOT an HTML block under CommonMark (after the opening tag there is `</a>`): it would be a paragraph of inline tags, so a block tokenizer is needed.
  markdownTokenName: 'htmlAnchor',
  markdownTokenizer: {
    name: 'htmlAnchor',
    level: 'block',
    start(src) {
      const found = /(^|\n)(?=<a\s+(?:id|name)\s*=)/.exec(src)
      return found ? found.index + found[1].length : -1
    },
    tokenize(src) {
      const match = new RegExp(`^(?:${ANCHOR_SOURCE}[ \\t]*(?:\\r?\\n|$))+`).exec(src)
      return match ? { type: 'htmlAnchor', raw: match[0], text: match[0].replace(/\s+$/, '') } : undefined
    },
  },
  parseMarkdown: (token) => ({ type: 'htmlAnchor', attrs: { raw: token.text } }),
  renderMarkdown: (node) => node.attrs.raw,
})

// Block HTML (`<div>`, comments `<!-- -->`...): marked already recognizes it as an "html" token.
export const HtmlBlock = Node.create({
  name: 'htmlBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,

  parseHTML() { return [{ tag: 'pre[data-html-block]', preserveWhitespace: 'full' }] },
  renderHTML() { return ['pre', { 'data-html-block': '', class: 'ow-raw-block' }, 0] },

  markdownTokenName: 'html',
  parseMarkdown(token) {
    if (!token.block) return null
    const text = String(token.raw ?? token.text ?? '').replace(/\s+$/, '')
    if (ONLY_ANCHORS.test(text)) return { type: 'htmlAnchor', attrs: { raw: text } }
    return text ? { type: 'htmlBlock', content: [{ type: 'text', text }] } : null
  },
  renderMarkdown: (node) => rawText(node),
})

// A tag is what the Markdown reader takes for one, so a `>` inside a quoted attribute does not end it.
let tagRule = null
const currentTag = (src) => {
  if (!tagRule) tagRule = new Lexer({ gfm: true }).tokenizer.rules.inline.tag
  return tagRule.exec(src)
}

// HTML tags inside text (`<span>`, `</span>`, `<br>`, `<!-- -->`): each is an indivisible element that shows the tag.
export const HtmlInline = Node.create({
  name: 'htmlInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return { html: { default: '', parseHTML: (element) => element.getAttribute('data-html-inline') || '' } }
  },
  parseHTML() { return [{ tag: 'span[data-html-inline]' }] },
  renderHTML({ node }) {
    const anchor = ANCHOR_PAIR.exec(node.attrs.html)
    return anchor ? ['span', { 'data-html-inline': node.attrs.html, class: 'ow-html-inline ow-anchor-inline', title: `#${anchor[1]}`, 'aria-label': `#${anchor[1]}` }] : ['span', { 'data-html-inline': node.attrs.html, class: 'ow-html-inline' }, node.attrs.html]
  },

  markdownTokenName: 'htmlInline',
  markdownTokenizer: {
    name: 'htmlInline',
    level: 'inline',
    // Entities (`&copy;`, `&#169;`...) also remain as written; `&lt; &gt; &amp; &quot;` are already handled by the editor.
    start: (src) => src.search(/<(?:[!?]|\/?[a-zA-Z])|&(?!(?:lt|gt|amp|quot);)#?\w+;/),
    tokenize(src) {
      const entity = /^&(?!(?:lt|gt|amp|quot);)(?:#\d{1,7}|#[xX][\da-fA-F]{1,6}|[a-zA-Z][a-zA-Z\d]{1,31});/.exec(src)
      if (entity) return { type: 'htmlInline', raw: entity[0], text: entity[0] }
      const pair = new RegExp(`^${ANCHOR_SOURCE}`).exec(src)
      if (pair) return { type: 'htmlInline', raw: pair[0], text: pair[0] }
      const match = currentTag(src)
      return match ? { type: 'htmlInline', raw: match[0], text: match[0] } : undefined
    },
  },
  parseMarkdown: (token) => ({ type: 'htmlInline', attrs: { html: token.raw } }),
  renderMarkdown: (node) => node.attrs.html,
})
