const test = require('node:test')
const assert = require('node:assert/strict')

test('a chat message carries the text exactly as typed', async () => {
  const [{ Editor }, { default: StarterKit }, { LiteralMarkdown }] = await Promise.all([
    import('@tiptap/core'), import('@tiptap/starter-kit'), import('../src/lib/safeWriteExtensions.js'),
  ])
  const typed = 'A & B <tag> a > b, allow_url_include, 2*3, C:\\dir\\_x and &amp;'
  const paragraph = (content) => ({ type: 'paragraph', content })
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, LiteralMarkdown],
    content: { type: 'doc', content: [paragraph([{ type: 'text', text: typed }]), paragraph([{ type: 'text', text: 'x && y', marks: [{ type: 'code' }] }, { type: 'text', text: ' and ' }, { type: 'text', text: 'R&D', marks: [{ type: 'bold' }] }])] },
  })
  assert.equal(editor.getMarkdown(), `${typed}\n\n\`x && y\` and **R&D**`)
  editor.destroy()
})
