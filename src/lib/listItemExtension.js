import { ListItem } from '@tiptap/extension-list'

/**
 * List item that, when writing Markdown, indents nested content by the width of its marker ("- " = 2, "1. " = 3, "10. " = 4).
 * The default item always indents by 2 spaces: under "1. " the nested list was no longer nested under CommonMark (at least the marker width is required),
 * and other programs (GitHub...) showed it as a separate list.
 */
function marker(context) {
  if (context.parentType === 'orderedList') {
    const start = context.meta?.parentAttrs?.start || 1
    return `${start + (context.index || 0)}. `
  }
  return '- '
}

export const MarkdownListItem = ListItem.extend({
  renderMarkdown(node, helpers, context) {
    if (!node || !Array.isArray(node.content)) return ''
    const prefix = marker(context || {})
    const pad = ' '.repeat(prefix.length)
    const [first, ...children] = node.content
    // Following lines of the first block are indented too: an unindented code block left the list.
    let output = `${prefix}${helpers.renderChildren([first]).split('\n').map((line, index) => (index && line ? `${pad}${line}` : line)).join('\n')}`
    children.forEach((child, index) => {
      const rendered = helpers.renderChild?.(child, index + 1) ?? helpers.renderChildren([child])
      if (rendered === undefined || rendered === null) return
      const lines = rendered.split('\n').map((line) => (line ? `${pad}${line}` : ''))
      // A paragraph after the first is separated by a blank line; a nested list follows immediately.
      output += `${child.type === 'paragraph' ? '\n\n' : '\n'}${lines.join('\n')}`
    })
    return output
  },
})
