const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { searchFiles, formatSearch } = require('../electron/project-search.cjs')

test('allo scadere del tempo la ricerca torna incompleta invece di fallire', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-budget-'))
  try {
    fs.writeFileSync(path.join(root, 'a.md'), 'zenzero\n')
    const whole = await searchFiles({ root, start: root, pattern: 'zenzero' })
    assert.equal(whole.totalMatches, 1)
    assert.equal(whole.timedOut, undefined)
    for (const output of ['files', 'count']) {
      const cut = await searchFiles({ root, start: root, pattern: 'zenzero|pepe', output, budgetMs: 0 })
      assert.equal(cut.timedOut, true)
      assert.match(formatSearch(cut), /INCOMPLETE/)
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
