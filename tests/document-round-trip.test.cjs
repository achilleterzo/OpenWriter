const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { performance } = require('node:perf_hooks')

// The editor without a window, with the same extensions the document pane uses.
const load = () => Promise.all([import('@tiptap/core'), import('../src/lib/documentSchema.js'), import('marked'), import('../src/lib/safeWriteExtensions.js')])

async function openEditor(content, contentType = 'markdown') {
  const [{ Editor }, { documentExtensions }] = await load()
  const editor = new Editor({ element: null, extensions: documentExtensions(), content, contentType })
  // Headless editors do not install the view plugins on their own.
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
  return editor
}

async function roundTrip(markdown) {
  const editor = await openEditor(markdown)
  const before = editor.state.doc
  editor.commands.setTextSelection(1)
  const written = editor.getMarkdown()
  assert.ok(editor.state.doc.eq(before), 'placing the cursor changed the document')
  editor.destroy()
  return written
}

async function serializeMarkdown(markdown) {
  const editor = await openEditor(markdown)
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
  const original = fs.readFileSync(path.join(folder, name), 'utf8')

  test(`first save keeps ${name} exactly as written`, async () => {
    assert.equal(await roundTrip(original), original)
  })

  test(`open and save keeps what ${name} says`, async () => {
    const written = await serializeMarkdown(original)
    assert.equal(await seen(written), await seen(original))
    // A definition nobody uses renders as nothing: it must still be in the file.
    for (const definition of original.match(/^\[[^\]^]+\]: .*$/gm) || []) assert.ok(written.includes(definition), definition)
  })

  test(`a visual insertion survives a save and undo restores the exact source of ${name}`, async () => {
    const editor = await openEditor(original)
    const paragraph = editor.schema.nodes.paragraph.create(null, editor.schema.text('Added text.'))
    editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, paragraph))
    const edited = editor.getMarkdown()
    assert.equal(await seen(edited), await seen(original + '\n\nAdded text.'))
    assert.equal(await serializeMarkdown(edited), edited)
    assert.equal(editor.commands.undo(), true)
    assert.equal(editor.getMarkdown(), original)
    editor.destroy()
  })

  test(`saving ${name} again changes nothing`, async () => {
    const written = await serializeMarkdown(original)
    assert.equal(await roundTrip(written), written)
    assert.equal(await serializeMarkdown(written), written)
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
  'an ampersand stays as written': ['A & B, AT&T and ?a=1&b=2', 'A & B, AT&T and ?a=1&b=2'],
  'underscores inside words stay as written': ['allow_url_include, a__b and perché_no_2', 'allow_url_include, a__b and perché_no_2'],
  'underscores that would read as emphasis stay escaped': ['\\_word\\_ and \\_\\_init\\_\\_', '\\_word\\_ and \\_\\_init\\_\\_'],
  'text that reads as an entity stays text': ['write &amp;amp; here', 'write &amp;amp; here'],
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
    for (const written of [await roundTrip(input), await serializeMarkdown(input)]) {
      if (title.startsWith('a pipe')) assert.ok(written.includes(expected), written)
      else assert.equal(written, expected)
    }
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
    const serialized = await serializeMarkdown(input)
    assert.ok(serialized.includes(code), serialized)
    assert.equal(await seen(serialized), await seen(input))
    assert.equal(await serializeMarkdown(serialized), serialized)
  }
})

test('open and save keeps hard breaks in multiline headings', async () => {
  for (const input of ['title  \nnext\n====', 'title   \nnext\n====', 'title\\\nnext\n====']) {
    const written = await roundTrip(input)
    assert.equal(written, input)
    const serialized = await serializeMarkdown(input)
    assert.ok(serialized.includes('<br>'), input)
    assert.equal(await seen(serialized), await seen(input))
    assert.equal(await seen(written), await seen(input))
    assert.equal(await roundTrip(written), written)
  }
})

test('imported HTML is converted to Markdown', async () => {
  // Supply the text node of the imported paragraph to the headless DOM parser.
  const previous = global.window
  global.window = { DOMParser: class {
    parseFromString(html) {
      assert.equal(html, '<body><p>Imported</p></body>')
      const text = { nodeType: 3, nodeValue: 'Imported', nextSibling: null }
      return { body: { firstChild: text, childNodes: [text] } }
    }
  } }
  try {
    const editor = await openEditor('<p>Imported</p>', 'html')
    assert.equal(editor.getMarkdown(), 'Imported')
    editor.commands.setContent('_source_', { contentType: 'markdown' })
    assert.equal(editor.getMarkdown(), '_source_')
    editor.commands.setContent('<p>Imported</p>', { contentType: 'html' })
    assert.equal(editor.getMarkdown(), 'Imported')
    editor.destroy()
  } finally {
    if (previous === undefined) delete global.window
    else global.window = previous
  }
})

test('whole-source edits change the saved text even when the visible blocks are equal', async () => {
  const editor = await openEditor('* item\n')
  let updates = 0
  editor.on('update', () => { updates += 1 })
  const before = editor.state.doc
  editor.chain().insertContentAt({ from: 0, to: before.content.size }, '- item\n', { contentType: 'markdown' }).run()
  assert.ok(before.content.eq(editor.state.doc.content))
  assert.equal(editor.getMarkdown(), '- item\n')
  assert.equal(updates, 1)
  assert.ok(!before.eq(editor.state.doc))
  const { closeHistory } = await import('@tiptap/pm/history')
  editor.view.dispatch(closeHistory(editor.state.tr.insertText('new ', 3)))
  assert.match(editor.getMarkdown(), /new item/)
  assert.equal(editor.commands.undo(), true)
  assert.equal(editor.getMarkdown(), '- item\n')
  assert.equal(editor.commands.undo(), true)
  assert.equal(editor.getMarkdown(), '* item\n')
  editor.destroy()
})

test('replacing the source preserves spacing and clears the previous source on empty input', async () => {
  const editor = await openEditor('Old')
  for (const source of ['| a |\n|---|\n| b |', '| a  |\n|---|\n| b  |', '\n\n', '', '  ']) {
    editor.commands.insertContentAt({ from: 0, to: editor.state.doc.content.size }, source, { contentType: 'markdown' })
    assert.equal(editor.getMarkdown(), source)
  }
  assert.equal(editor.state.doc.textContent, '')
  editor.destroy()
})

test('assistant replacements preserve changes to Markdown punctuation', async () => {
  const { trackEdit } = await import('../src/lib/pendingChangesExtension.js')
  const { replaceDocumentMarkdown } = await import('../src/lib/editorInsert.js')
  const editor = await openEditor('_word_')
  assert.equal(trackEdit(editor, () => replaceDocumentMarkdown(editor, '*word*')), true)
  assert.equal(editor.getMarkdown(), '*word*')
  editor.destroy()
})

// The exact text written after a visual edit elsewhere in the document: `seen` collapses whitespace inside attributes,
// so it cannot tell whether a link still points to the same file.
async function editTitle(markdown) {
  const editor = await openEditor(markdown)
  editor.view.dispatch(editor.state.tr.insertText('New ', 1))
  const written = editor.getMarkdown()
  editor.destroy()
  return written
}

test('a visual edit keeps every space written inside a table cell', async () => {
  const cell = '[a](<a  b.md> "c  d") ![e  f](<g  h.png>) <span title="i  j">k</span> $l  m$ n\u00a0\u00a0o'
  const written = await editTitle(`Title\n\n| item |\n| --- |\n| ${cell} |`)
  assert.ok(written.startsWith('New Title\n\n'), written)
  assert.ok(written.includes(`| ${cell} |`), written)
})

test('a visual edit keeps column alignment, hard breaks and a missing cell', async () => {
  const written = await editTitle('Title\n\n| a | b | c | d |\n|:--|--:|:-:|---|\n| one<br>two | 2 | 3 |')
  assert.equal(written, [
    'New Title', '',
    '| a          | b   | c   | d   |',
    '| :---------- | ---: | :---: | --- |',
    '| one<br>two | 2   | 3   |     |',
  ].join('\n'))
})

test('a visual edit keeps inline HTML the reader takes for a tag', async () => {
  for (const line of [
    'A <a href="x" title="1 > 0">link</a>.',
    "A <span data-a='>' b=\">\">x</span> and <br/>.",
    'A <?php a > b ?> and <!DOCTYPE html> and <![CDATA[x>y]]>.',
    'A <a href=x\ntitle="y > z">link</a>.',
  ]) {
    assert.equal(await editTitle(`Title\n\n${line}`), `New Title\n\n${line}`)
  }
})

async function openReviewed(content) {
  const [{ Editor }, { documentExtensions }] = await load()
  const review = await import('../src/lib/pendingChangesExtension.js')
  const { replaceDocumentMarkdown } = await import('../src/lib/editorInsert.js')
  const editor = new Editor({ element: null, extensions: [...documentExtensions(), review.PendingChanges], content, contentType: 'markdown' })
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
  // A headless editor reports itself destroyed, and the review is then not saved with the session.
  Object.defineProperty(editor, 'isDestroyed', { value: false })
  const rewrite = (markdown) => review.trackEdit(editor, () => replaceDocumentMarkdown(editor, markdown))
  return { editor, review, rewrite, count: () => review.getPending(editor.state).length }
}

test('an assistant edit of the Markdown spelling alone can be rejected', async () => {
  const { editor, review, rewrite, count } = await openReviewed('_word_')
  assert.equal(rewrite('*word*'), true)
  assert.equal(editor.getMarkdown(), '*word*')
  assert.equal(count(), 1)
  review.rejectAll(editor)
  assert.equal(editor.getMarkdown(), '_word_')
  assert.equal(count(), 0)
  editor.destroy()
})

test('rejecting assistant edits of the text restores the file exactly as it was', async () => {
  const original = '* one\n* two\n\n__bold__'
  const { editor, review, rewrite, count } = await openReviewed(original)
  rewrite('- one\n- two\n\n**bold**')
  rewrite('- one\n- three\n\n**bold**')
  assert.equal(count(), 1)
  review.rejectAll(editor)
  assert.equal(editor.getMarkdown(), original)
  editor.destroy()
})

test('an accepted spelling change stays, and one undone by the assistant leaves nothing to review', async () => {
  const { editor, review, rewrite, count } = await openReviewed('_word_')
  rewrite('*word*')
  rewrite('_word_')
  assert.equal(count(), 0)
  rewrite('*word*')
  review.acceptAll(editor)
  assert.equal(count(), 0)
  assert.equal(editor.getMarkdown(), '*word*')
  editor.destroy()
})

test('a spelling change waiting for review can still be rejected after a restart', async () => {
  const first = await openReviewed('_word_')
  first.rewrite('*word*')
  const saved = JSON.parse(JSON.stringify(first.review.serializePending(first.editor)))
  first.editor.destroy()

  const second = await openReviewed('*word*')
  assert.equal(second.review.restorePending(second.editor, saved), true)
  assert.equal(second.count(), 1)
  second.review.rejectAll(second.editor)
  assert.equal(second.editor.getMarkdown(), '_word_')
  second.editor.destroy()
})

test('setContent keeps the new Markdown source unchanged until edited', async () => {
  const editor = await openEditor('# Old\n\n- item\n')
  const next = '# New\n\n1. first\n\n| a |\n|---|\n| b   |\n'
  editor.commands.setContent(next, { contentType: 'markdown', emitUpdate: false })
  assert.equal(editor.getMarkdown(), next)
  editor.view.dispatch(editor.state.tr.insertText('Edited ', 1))
  assert.match(editor.getMarkdown(), /^# Edited New/)
  editor.destroy()
})

test('insertContent and insertContentAt keep Markdown command support', async () => {
  const first = await openEditor('Start\n')
  assert.equal(first.commands.insertContent('**bold** text', { contentType: 'markdown' }), true)
  assert.equal(first.getMarkdown(), '**bold** text\n\nStart')
  first.destroy()

  const second = await openEditor('Start\n')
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
    const startSerialization = performance.now()
    const serialized = await serializeMarkdown(input)
    assert.ok(performance.now() - startSerialization < 1500, `serializing ${count} tables took too long`)
    assert.equal(await seen(serialized), await seen(input))
    assert.equal(await serializeMarkdown(serialized), serialized)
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

// Replaces the text from the start of `first` to the end of `last` with a replacement of several lines.
async function replaceBetween(document, first, last, replacement) {
  const { replaceRangeWithMarkdown } = await import('../src/lib/editorInsert.js')
  const editor = await openEditor(document)
  const positionOf = (needle) => {
    let found = null
    editor.state.doc.descendants((node, pos) => { if (node.isText && node.text.includes(needle)) found = pos + node.text.indexOf(needle) })
    return found
  }
  replaceRangeWithMarkdown(editor, positionOf(first), positionOf(last) + last.length, replacement)
  const written = editor.getMarkdown()
  editor.destroy()
  return written
}

test('a replacement from one paragraph into the next does not split them', async () => {
  for (const [document, first, last, replacement, expected] of [
    ['Alpha beta gamma.\n\nDelta epsilon zeta.', 'gamma', 'Delta', 'GAMMA.\n\nDELTA', 'Alpha beta GAMMA.\n\nDELTA epsilon zeta.'],
    ['Alpha beta.\n\nGamma delta.', 'Alpha', 'Gamma', 'One.\n\nTwo', 'One.\n\nTwo delta.'],
    ['Alpha beta.\n\nGamma delta.', 'beta', 'delta.', 'B.\n\nD.', 'Alpha B.\n\nD.'],
    ['Alpha **beta** gamma.\n\nDelta epsilon.', 'gamma', 'Delta', 'G.\n\n*D*', 'Alpha **beta** G.\n\n*D* epsilon.'],
    ['# The Title\n\nAlpha beta.', 'Title', 'Alpha beta.', 'New\n\nText.', '# The New\n\nText.'],
  ]) {
    assert.equal(await replaceBetween(document, first, last, replacement), expected)
  }
})

test('a replacement of whole blocks still takes the type written in it', async () => {
  assert.equal(await replaceBetween('Alpha.\n\nBeta.', 'Alpha.', 'Beta.', '## Heading\n\nBody.'), '## Heading\n\nBody.')
})
