const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { searchFiles } = require('../electron/project-search.cjs')

test('ricerca: con le letture in parallelo i risultati restano nell\'ordine dell\'albero, anche quando vengono tagliati', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-search-order-'))
  try {
    const expected = []
    for (const folder of ['a', 'a/interna', 'b', 'c/d/e']) {
      fs.mkdirSync(path.join(root, folder), { recursive: true })
    }
    // Il primo file di ogni gruppo è il più grande: finisce di leggersi dopo i successivi.
    for (const name of ['a/1.md', 'a/2.md', 'a/interna/3.md', 'b/4.md', 'c/d/e/5.md', 'c/6.md', 'z.md']) {
      fs.writeFileSync(path.join(root, name), `faro\n${/[14]\.md$/.test(name) ? 'x\n'.repeat(200000) : ''}`)
      expected.push(name)
    }
    const all = await searchFiles({ pattern: 'faro', root, start: root })
    const order = ['a/1.md', 'a/2.md', 'a/interna/3.md', 'b/4.md', 'c/6.md', 'c/d/e/5.md', 'z.md']
    assert.deepEqual(all.results.map((entry) => entry.path), order)
    assert.equal(all.filesSearched, expected.length)
    const cut = await searchFiles({ pattern: 'faro', root, start: root, maxResults: 3 })
    assert.deepEqual(cut.results.map((entry) => entry.path), order.slice(0, 3))
    assert.equal(cut.truncated, true)
    assert.equal(cut.filesMatched, expected.length)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
