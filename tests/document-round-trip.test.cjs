const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { performance } = require('node:perf_hooks')

// The editor without a window, with the same extensions the document pane uses.
const load = () => Promise.all([import('@tiptap/core'), import('../src/lib/documentSchema.js'), import('marked'), import('../src/lib/safeWriteExtensions.js')])

async function roundTrip(markdown) {
  const [{ Editor }, { documentExtensions }] = await load()
  const editor = new Editor({ element: null, extensions: documentExtensions(), content: markdown, contentType: 'markdown' })
  const written = editor.getMarkdown()
  editor.destroy()
  return written
}

async function serializeMarkdown(markdown) {
  const [{ Editor }, { documentExtensions }] = await load()
  const editor = new Editor({ element: null, extensions: documentExtensions(), content: markdown, contentType: 'markdown' })
  const written = editor.markdown.serialize(editor.getJSON())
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
  const blockTags = /(?:address|article|aside|blockquote|caption|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|section|table|tbody|td|tfoot|th|thead|tr|ul)/i
  return marked.parse(markdown.replace(/\r\n?/g, '\n'), { gfm: true })
    .split(/(<pre>[\s\S]*?<\/pre>|<code>[\s\S]*?<\/code>)/)
    .map((part) => (part.startsWith('<pre>') || part.startsWith('<code>') ? part : part
      // Paragraph endings are structural: a blank line must not compare equal to a space.
      .replace(/<\/p>\s*<p(?: [^>]*)?>/g, '\u241E')
      .replace(/<\/?p(?: [^>]*)?>/g, '')
      .replace(/<br\s*\/?>/g, '<br>')
      .replace(/\s+/g, ' ')
      // Only block tags may lose adjacent whitespace. Inline tags carry word boundaries.
      .replace(new RegExp(`\\s*(<\\/?${blockTags.source}(?:\\s[^>]*)?>)\\s*`, 'gi'), '$1')
      .replace(/(\[\^[^\]]+\]:[^\u241E]*)\u241E/g, '$1 ')
      .trim()))
    .join('')
    .replace(/&(?:lt|gt|quot|#39|amp);/g, (entity) => entities[entity])
    .trim()
}

test('the comparison keeps inline spaces and paragraph boundaries', async () => {
  assert.notEqual(await seen('a **b** c'), await seen('a**b**c'))
  assert.notEqual(await seen('a\n\nb'), await seen('a b'))
})

test('the comparison keeps inline code whitespace', async () => {
  assert.notEqual(await seen('`   a   `'), await seen('`  a  `'))
  assert.notEqual(await seen('`  a  `'), await seen('` a `'))
  assert.notEqual(await seen('`  `'), await seen('` `'))
  assert.notEqual(await seen('`\ta\t`'), await seen('`a`'))
  assert.notEqual(await seen('`a  b`'), await seen('`a b`'))
})

const folder = path.join(__dirname, 'fixtures', 'documents')

for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.md'))) {
  const original = fs.readFileSync(path.join(folder, name), 'utf8').replace(/\r\n/g, '\n')

  test(`first save keeps ${name} exactly as written`, async () => {
    assert.equal(await roundTrip(original), original)
  })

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
  'inline and block formulas keep their source even when rendering fails': [
    'An $x_i$ and $\\unknown{a_b}$.\n\n$$\na_1 * b_2\n$$',
    'An $x_i$ and $\\unknown{a_b}$.\n\n$$\na_1 * b_2\n$$',
  ],
  'a pipe in a table cell stays in the cell': ['| a |\n|---|\n| x \\| y `p\\|q` |', '| x \\| y `p\\|q` |'],
  'a pipe in inline code is kept as part of the raw table': ['| a |\n|---|\n| `x|y` |', '| a |\n|---|\n| `x|y` |'],
  'a table row with extra cells is kept as written': ['| a |\n|---|\n| 1 | 2 |\n\nafter', '| a |\n|---|\n| 1 | 2 |\n\nafter'],
  'a later overflowing row after a plain row is kept as written': ['| a |\n|---|\nplain\n| 1 | 2 |\nafter', '| a |\n|---|\nplain\n| 1 | 2 |\nafter'],
  'a code block that contains a fence gets a longer one': ['````md\n```js\nx\n```\n````', '````md\n```js\nx\n```\n````'],
  'a code block whose language contains a backtick uses a tilde fence': ['~~~a`b\ncode\n~~~', '~~~a`b\ncode\n~~~'],
  'a tilde code fence grows when the body contains tildes': ['~~~~a`b\n~~~\ncode\n~~~~', '~~~~a`b\n~~~\ncode\n~~~~'],
  'inline code with backticks keeps them': ['``a ` b`` and `` ` ``', '``a ` b`` and `` ` ``'],
  'text that looks like a title or a list stays text': ['\\# a\n\n\\- b\n\n1998\\. c\n\n\\+ d', '\\# a\n\n\\- b\n\n1998\\. c\n\n\\+ d'],
  'a title keeps its closing hash sign': ['# C \\#', '# C \\#'],
  'HTML entities stay as written': ['&copy; &#169; &#xA9;', '&copy; &#169; &#xA9;'],
  'a standalone &nbsp; paragraph is kept': ['a\n\n&nbsp;\n\nb', 'a\n\n&nbsp;\n\nb'],
  'two standalone &nbsp; paragraphs do not collapse': ['a\n\n&nbsp;\n\n&nbsp;\n\nb', 'a\n\n&nbsp;\n\n&nbsp;\n\nb'],
  'a document made only of &nbsp; is kept': ['&nbsp;', '&nbsp;'],
  'a document of only &nbsp; paragraphs does not collapse': ['&nbsp;\n\n&nbsp;', '&nbsp;\n\n&nbsp;'],
  'a literal non-breaking space paragraph is kept': ['a\n\n\u00A0\n\nb', 'a\n\n\u00A0\n\nb'],
  'a document made only of a literal non-breaking space is kept': ['\u00A0', '\u00A0'],
  'a link definition is not dropped': ['text\n\n[unused]: https://example.org', 'text\n\n[unused]: https://example.org'],
  'a byte order mark does not break the front matter': ['\uFEFF---\na: 1\n---\n\ntext', '---\na: 1\n---\n\ntext'],
  'a list item that starts with code keeps it inside': ['- ```\n  x\n  ```', '- ```\n  x\n  ```'],
  'a multiline inline comment keeps a line starting with a dash': ['[//]: # (first\n- second)', '[//]: # (first\n- second)'],
  'inline code keeps spaces at both edges': ['`  a  `', '`  a  `'],
  'inline code keeps three spaces at both edges': ['`   a   `', '`   a   `'],
  'inline code keeps asymmetric edge spaces': ['`  a` and `a  `', '`  a` and `a  `'],
  'inline code made only of spaces stays code': ['`  ` and ` `', '`  ` and ` `'],
  'inline code keeps tab padding inside the span': ['`\ta\t`', '`\ta\t`'],
  'inline code with one padding space keeps its content': ['` a `', '` a `'],
}

test('text that starts like a block is escaped before it is written', async () => {
  const [, , , { escapeBlockStarts }] = await load()
  assert.equal(escapeBlockStarts('title\n===\nnext'), 'title\n\\===\nnext')
  assert.equal(escapeBlockStarts('text\n|---|\n1. continuation'), 'text\n\\|---|\n1\\. continuation')
})

for (const [title, [input, expected]] of Object.entries(exact)) {
  test(`open and save: ${title}`, async () => {
    const written = await roundTrip(input)
    if (title.startsWith('a pipe')) assert.ok(written.includes(expected), written)
    else assert.equal(written, expected)
  })
}

test('overflowingTable ignores protected pipes and stops at following blocks', async () => {
  const [, , , { overflowingTable }] = await load()
  assert.equal(overflowingTable('| a |\n|---|\n| a\\|b |'), null)
  assert.equal(overflowingTable('| a |\n|---|\n| `a|b` |'), '| a |\n|---|\n| `a|b` |')
  assert.equal(overflowingTable('| a |\n|---|\n| 1 | 2 |\n> quote | x |'), '| a |\n|---|\n| 1 | 2 |')
  assert.equal(overflowingTable('| a |\n|---|\n| 1 | 2 |\n# title | x |'), '| a |\n|---|\n| 1 | 2 |')
  assert.equal(overflowingTable('| a |\n|---|\nplain\n| 1 | 2 |'), '| a |\n|---|\nplain\n| 1 | 2 |')
})

test('open and save keeps inline code spaces inside table cells', async () => {
  for (const [input, code] of [
    ['| a |\n|---|\n| `  a  ` |', '`  a  `'],
    ['| a |\n|---|\n| `a  b` |', '`a  b`'],
    ['| a |\n|---|\n| `\ta\t` |', '`\ta\t`'],
  ]) {
    const written = await roundTrip(input)
    assert.ok(written.includes(code), written)
    assert.equal(await seen(written), await seen(input))
    assert.equal(await roundTrip(written), written)
  }
})

test('open and save keeps hard breaks in multiline headings', async () => {
  for (const input of ['title  \nnext\n====', 'title   \nnext\n====', 'title\\\nnext\n====']) {
    const written = await roundTrip(input)
    assert.equal(written, input)
    assert.ok((await serializeMarkdown(input)).includes('<br>'), input)
    assert.equal(await seen(written), await seen(input))
    assert.equal(await roundTrip(written), written)
  }
})

test('setContent keeps the new Markdown source unchanged until edited', async () => {
  const [{ Editor }, { documentExtensions }] = await load()
  const editor = new Editor({ element: null, extensions: documentExtensions(), content: '# Old\n\n- item\n', contentType: 'markdown' })
  const next = '# New\n\n1. first\n\n| a |\n|---|\n| b   |\n'
  editor.commands.setContent(next, { contentType: 'markdown', emitUpdate: false })
  assert.equal(editor.getMarkdown(), next)
  editor.destroy()
})

test('insertContent and insertContentAt keep Markdown command support', async () => {
  const [{ Editor }, { documentExtensions }] = await load()
  const first = new Editor({ element: null, extensions: documentExtensions(), content: 'Start\n', contentType: 'markdown' })
  assert.equal(first.commands.insertContent('**bold** text', { contentType: 'markdown' }), true)
  assert.equal(first.getMarkdown(), '**bold** text\n\nStart')
  first.destroy()

  const second = new Editor({ element: null, extensions: documentExtensions(), content: 'Start\n', contentType: 'markdown' })
  const end = second.state.doc.content.size - 1
  assert.equal(second.commands.insertContentAt(end, ' [link](https://example.com)', { contentType: 'markdown' }), true)
  assert.equal(second.getMarkdown(), 'Start\n\n [link](https://example.com)')
  second.destroy()
})

test('round trip keeps boundaries between adjacent linked inline code spans', async () => {
  for (const input of [
    '[`x`](url)[`y`](other)',
    '[`x`](url)`plain`',
    '`plain`[`x`](url)',
    '[`x`](url) [`y`](other)',
  ]) {
    assert.equal(await roundTrip(input), input)
    assert.equal(await serializeMarkdown(input), input)
  }
})

test('open and save accepts every private-use character and sentinel-like text', async () => {
  const privateUse = Array.from({ length: 0x1900 }, (_, index) => String.fromCharCode(0xE000 + index)).join('')
  for (const input of [privateUse, '\uE00020; and \uE000s; and `  a  `']) {
    assert.equal(await roundTrip(input), input)
    assert.equal(await serializeMarkdown(input), input)
  }
})

test('repeated tables open and save unchanged without slowing down', async () => {
  for (const count of [200, 400]) {
    const input = '| a |\n|---|\n| b |\n\n'.repeat(count)
    const started = performance.now()
    const written = await roundTrip(input)
    const elapsed = performance.now() - started
    assert.equal(written, input)
    assert.ok(elapsed < 1500, `opening and saving ${count} tables took ${elapsed.toFixed(0)} ms`)
  }
})

test('overflowingTable counts many columns in linear time', async () => {
  const [, , , { overflowingTable }] = await load()
  const row = `| ${Array.from({ length: 2000 }, (_, index) => index).join(' | ')} |`
  const source = `| a |\n|---|\n${row}`
  const started = performance.now()
  assert.equal(overflowingTable(source), source)
  assert.ok(performance.now() - started < 500, 'overflowingTable took too long with 2000 columns')
})
