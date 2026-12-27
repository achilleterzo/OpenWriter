const test = require('node:test')
const assert = require('node:assert/strict')

test('le sinapsi nuove crescono una dopo l\'altra; quelle già comparse restano intere', async () => {
  const { createEdgeReveal } = await import('../src/lib/edgeReveal.js')
  const reveal = createEdgeReveal()
  assert.deepEqual(reveal.progress(['a', 'b'], 1000), [0, 0])
  const [first, second] = reveal.progress(['a', 'b'], 1500)
  assert.ok(first > second && second > 0 && first < 1)
  assert.deepEqual(reveal.progress(['a', 'b'], 5000), [1, 1])
  assert.deepEqual(reveal.progress(['a', 'b', 'c'], 5000), [1, 1, 0])
  // Con molte sinapsi insieme partono tutte entro pochi secondi.
  const many = Array.from({ length: 200 }, (_, index) => `e${index}`)
  reveal.reset()
  reveal.progress(many, 0)
  assert.ok(reveal.progress(many, 3400).every((grow) => grow === 1))
})
