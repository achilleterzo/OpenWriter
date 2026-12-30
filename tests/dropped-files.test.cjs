const test = require('node:test')
const assert = require('node:assert/strict')
const { createDuplicateCheck } = require('../electron/dropped-duplicates.cjs')

test('trascinamento: lo stesso file tra `files` e `items` conta una volta, anche con date diverse; una cartella solo in `items` resta', async () => {
  const { droppedFiles } = await import('../src/lib/droppedFiles.js')
  const image = { name: 'foto.jpg', size: 10, lastModified: 1000 }
  const copy = { ...image, lastModified: 1007 }
  const folder = { name: 'cartella', size: 0 }
  const item = (file) => ({ kind: 'file', getAsFile: () => file })
  assert.deepEqual(droppedFiles({ files: [image], items: [item(copy), item(folder), { kind: 'string' }] }), [image, folder])
})

test('trascinamento: stesso nome e contenuto è un doppione; contenuto o nome diverso no', () => {
  const isDuplicate = createDuplicateCheck()
  assert.equal(isDuplicate('foto.jpg', Buffer.from('uno')), false)
  assert.equal(isDuplicate('Foto.jpg', Buffer.from('uno')), true)
  assert.equal(isDuplicate('foto.jpg', Buffer.from('due')), false)
  assert.equal(isDuplicate('altra.jpg', Buffer.from('uno')), false)
})
