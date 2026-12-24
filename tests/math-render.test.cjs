const test = require('node:test')
const assert = require('node:assert/strict')
const { extractMath, restoreMath, withMathMl, withMathImages } = require('../electron/math-render.cjs')

test('le formule escono dal Markdown e tornano nella forma dell\'editor, senza toccare codice e prezzi', () => {
  const markdown = 'Sia $a_1 * b_2$ e costa $5 e $10.\n\n$$\nI=(x,y,z)\n$$\n\n```\n$no_math$\n```\n\n`$x$`'
  const { markdown: prepared, items } = extractMath(markdown)
  assert.equal(items.length, 2)
  assert.match(prepared, /owmathi0x/)
  assert.match(prepared, /\nowmathb1x\n/)
  assert.match(prepared, /\$no_math\$/)
  assert.match(prepared, /`\$x\$`/)
  const html = restoreMath('<p>Sia owmathi0x e</p>\n<p>owmathb1x</p>\n', items)
  assert.match(html, /<span data-math-inline="\$a_1 \* b_2\$">/)
  assert.match(html, /<pre data-math-block="">\$\$\nI=\(x,y,z\)\n\$\$<\/pre>/)
})

test('per il PDF le formule diventano MathML', () => {
  const html = withMathMl('<p>x <span data-math-inline="$a^2$" class="ow-math">$a^2$</span></p><pre data-math-block="" class="ow-raw-block">$$\nI=(x,y)\n$$</pre>')
  assert.equal((html.match(/<math/g) || []).length, 2)
  assert.doesNotMatch(html, /data-math/)
  assert.match(html, /display="block"/)
})

test('per il DOCX le formule diventano immagini, o restano testo se non si disegnano', async () => {
  const input = '<p><span data-math-inline="$a$">$a$</span> <span data-math-inline="$b$">$b$</span></p>'
  const html = await withMathImages(input, async (list) => list.map(({ tex }) => (tex === 'a' ? { src: 'data:image/png;base64,AA', width: 10, height: 12 } : null)))
  assert.match(html, /<img src="data:image\/png;base64,AA" alt="\$a\$" width="10" height="12">/)
  assert.match(html, /\$b\$/)
  assert.equal(await withMathImages('<p>niente</p>', async () => { throw new Error('non serve') }), '<p>niente</p>')
})
