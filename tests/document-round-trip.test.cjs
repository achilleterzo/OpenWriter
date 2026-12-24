const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// The editor without a window, with the same extensions the document pane uses.
const load = () => Promise.all([import('@tiptap/core'), import('../src/lib/documentSchema.js'), import('marked')])

async function roundTrip(markdown) {
  const [{ Editor }, { documentExtensions }] = await load()
  const editor = new Editor({ element: null, extensions: documentExtensions(), content: markdown, contentType: 'markdown' })
  const written = editor.getMarkdown()
  editor.destroy()
  return written
}

/*
 * What a reader of the file sees: its HTML as a Markdown reader renders it, without the
 * differences that are only a way of writing (`*` or `-` for a list, padding of a table,
 * `&lt;` or `<`, a blank line more). Text, structure, link targets and code stay.
 */
async function seen(markdown) {
  const [, , { Marked }] = await load()
  // A reader of its own: the editor adds its tokenizers to the shared one.
  const marked = new Marked()
  const entities = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' }
  return marked.parse(markdown.replace(/\r\n?/g, '\n'), { gfm: true })
    .split(/(<pre>[\s\S]*?<\/pre>)/)
    .map((part) => (part.startsWith('<pre>') ? part : part
      .replace(/<\/?p(?: [^>]*)?>/g, ' ')
      .replace(/<br\s*\/?>/g, '<br>')
      .replace(/\s+/g, ' ')
      .replace(/ ?(<[^>]+>) ?/g, '$1')
      .trim()))
    .join('')
    .replace(/&(?:lt|gt|quot|#39|amp);/g, (entity) => entities[entity])
    .trim()
}

const folder = path.join(__dirname, 'fixtures', 'documents')

for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.md'))) {
  const original = fs.readFileSync(path.join(folder, name), 'utf8').replace(/\r\n/g, '\n')

  test(`open and save keeps what ${name} says`, async () => {
    const written = await roundTrip(original)
    assert.equal(await seen(written), await seen(original))
    // A definition nobody uses renders as nothing: it must still be in the file.
    for (const definition of original.match(/^\[[^\]^]+\]: .*$/gm) || []) assert.ok(written.includes(definition), definition)
  })

  test(`saving ${name} again changes nothing`, async () => {
    const written = await roundTrip(original)
    assert.equal(await roundTrip(written), written)
  })
}

// One case for each way text was lost or changed: what is written must be exactly this.
const exact = {
  'a pipe in a table cell stays in the cell': ['| a |\n|---|\n| x \\| y `p\\|q` |', '| x \\| y `p\\|q` |'],
  'a table row with extra cells is kept as written': ['| a |\n|---|\n| 1 | 2 |\n\nafter', '| a |\n|---|\n| 1 | 2 |\n\nafter'],
  'a code block that contains a fence gets a longer one': ['````md\n```js\nx\n```\n````', '````md\n```js\nx\n```\n````'],
  'inline code with backticks keeps them': ['``a ` b`` and `` ` ``', '``a ` b`` and `` ` ``'],
  'text that looks like a title or a list stays text': ['\\# a\n\n\\- b\n\n1998\\. c\n\n\\+ d', '\\# a\n\n\\- b\n\n1998\\. c\n\n\\+ d'],
  'a title keeps its closing hash sign': ['# C \\#', '# C \\#'],
  'HTML entities stay as written': ['&copy; &#169; &#xA9;', '&copy; &#169; &#xA9;'],
  'an empty paragraph marker is still an empty paragraph': ['a\n\n&nbsp;\n\n&nbsp;\n\nb', 'a\n\n\n\n&nbsp;\n\nb'],
  'a link definition is not dropped': ['text\n\n[unused]: https://example.org', 'text\n\n[unused]: https://example.org'],
  'a byte order mark does not break the front matter': ['\uFEFF---\na: 1\n---\n\ntext', '---\na: 1\n---\n\ntext'],
  'a list item that starts with code keeps it inside': ['- ```\n  x\n  ```', '- ```\n  x\n  ```'],
}

for (const [title, [input, expected]] of Object.entries(exact)) {
  test(`open and save: ${title}`, async () => {
    const written = await roundTrip(input)
    if (title.startsWith('a pipe')) assert.ok(written.includes(expected), written)
    else assert.equal(written, expected)
  })
}
