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
import { Marked } from 'marked'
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

// The link shows where it points (tooltip) and opens with Ctrl+click: a plain click remains for placing the cursor and editing the text.
const documentLink = (linkTitle) => Link.configure({ openOnClick: false }).extend({
  renderHTML({ HTMLAttributes }) {
    return ['a', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { title: linkTitle(HTMLAttributes.href) }), 0]
  },
  renderMarkdown(node, helpers) {
    const href = node.attrs?.href ?? ''
    const text = helpers.renderChildren(node)
    return `[${text}](${markdownTarget(href, node.attrs?.title ?? '')})`
  },
  // A link that wraps only an image becomes an image with its link (see imageExtension.js).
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
    // Moving the cursor after a final list, table or quotation must not insert a paragraph.
    StarterKit.configure({ trailingNode: false, heading: false, code: false, codeBlock: false, link: false, listItem: false, blockquote: false, paragraph: false, italic: false }),
    SafeCodeBlock,
    MarkdownItalic,
    AlignedParagraph,
    TextAlign,
    AlignedBlocks,
    AlertBlockquote,
    MarkdownListItem,
    documentLink(linkTitle),
    // A link may wrap inline code ([`file.md`](url)): in the default schema code excludes every other mark and the Markdown would be invalid.
    SafeCode.extend({ excludes: 'bold italic strike' }),
    AlignedHeading.configure({ levels: [1, 2, 3, 4, 5, 6, 7] }),
    TaskList,
    TaskItem.configure({ nested: true }),
    // GFM tables: without these extensions rows containing "|" disappeared on opening (and therefore from the file on save).
    SafeTable.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    // After the table: its recognition takes precedence.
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
    // Each editor gets its own marked instance so custom tokenizers do not accumulate across opened documents.
    DocumentMarkdown.configure({ marked: new Marked() }),
    SafeMarks,
  ]
}
