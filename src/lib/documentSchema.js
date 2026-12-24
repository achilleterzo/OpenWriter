/**
 * Extensions that decide how a document is read from Markdown and written back to it.
 * The editor (DocumentPane.jsx) and the open-and-save test use this one list, so the test
 * covers what really happens to a file. Extensions that only add interface behaviour
 * (search, notes, bookmarks…) stay in the component.
 */
import { mergeAttributes } from '@tiptap/core'
import Link from '@tiptap/extension-link'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { AlignedBlocks, AlignedHeading, AlignedParagraph, TextAlign } from './textAlignExtension.js'
import { DocumentImage } from './imageExtension.js'
import { markdownTarget } from './markdownSyntax.js'
import { MathBlock, MathInline } from './mathExtensions.js'
import { AlertBlockquote } from './alertExtension.js'
import { MarkdownItalic, SafeMarks } from './markExtensions.js'
import { FrontMatter, HtmlAnchor, HtmlBlock, HtmlInline } from './rawMarkdownExtensions.js'
import { FootnoteDefinition, FootnoteRef } from './footnoteExtensions.js'
import { MarkdownListItem } from './listItemExtension.js'
import { DocumentMarkdown, LinkDefinition, RawTable, SafeCode, SafeCodeBlock, SafeTable } from './safeWriteExtensions.js'

// Il collegamento mostra dove punta (tooltip) e si apre con Ctrl+clic: il clic semplice resta per posizionare il cursore e modificare il testo.
const documentLink = (linkTitle) => Link.configure({ openOnClick: false }).extend({
  renderHTML({ HTMLAttributes }) {
    return ['a', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { title: linkTitle(HTMLAttributes.href) }), 0]
  },
  renderMarkdown(node, helpers) {
    const href = node.attrs?.href ?? ''
    const text = helpers.renderChildren(node)
    return `[${text}](${markdownTarget(href, node.attrs?.title ?? '')})`
  },
  // Un link che racchiude solo un'immagine diventa un'immagine con il suo link (vedi imageExtension.js).
  parseMarkdown(token, helpers) {
    const only = token.tokens?.length === 1 && token.tokens[0].type === 'image' ? token.tokens[0] : null
    if (only) return helpers.createNode('image', { src: only.href, title: only.title, alt: only.text, href: token.href, linkTitle: token.title || null })
    return helpers.applyMark('link', helpers.parseInline(token.tokens || []), { href: token.href, title: token.title || null })
  },
})

// `resolveSource` turns an image source written in the file into one the page can load;
// `linkTitle` is the tooltip of a link.
export function documentExtensions({ resolveSource = (src) => src, linkTitle = (href) => href } = {}) {
  return [
    DocumentImage.configure({ allowBase64: true, resolveSource }),
    StarterKit.configure({ heading: false, code: false, codeBlock: false, link: false, listItem: false, blockquote: false, paragraph: false, italic: false }),
    SafeCodeBlock,
    MarkdownItalic,
    AlignedParagraph,
    TextAlign,
    AlignedBlocks,
    AlertBlockquote,
    MarkdownListItem,
    documentLink(linkTitle),
    // Un link può racchiudere codice in linea ([`file.md`](url)): nello schema predefinito il codice esclude ogni altro marchio e il Markdown non sarebbe valido.
    SafeCode.extend({ excludes: 'bold italic strike' }),
    AlignedHeading.configure({ levels: [1, 2, 3, 4, 5, 6, 7] }),
    TaskList,
    TaskItem.configure({ nested: true }),
    // Tabelle GFM: senza queste estensioni le righe con "|" sparivano all'apertura (e quindi anche dal file al salvataggio).
    SafeTable.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    // Dopo la tabella: il suo riconoscimento ha la precedenza.
    RawTable,
    FrontMatter,
    LinkDefinition,
    HtmlBlock,
    HtmlAnchor,
    HtmlInline,
    FootnoteRef,
    MathInline,
    MathBlock,
    FootnoteDefinition,
    DocumentMarkdown,
    SafeMarks,
  ]
}
