const test = require('node:test')
const assert = require('node:assert/strict')

test('documentRevision cambia con il testo e resta uguale a testo uguale', async () => {
  const { documentRevision } = await import('../src/lib/documentRevision.js')
  const text = '# Titolo\n\nUn paragrafo.\n'
  assert.equal(documentRevision(text), documentRevision(`${text}`))
  for (const other of [text.replace('Un', 'un'), `${text} `, text.replace('pa', 'ap'), '']) assert.notEqual(documentRevision(other), documentRevision(text))
})
