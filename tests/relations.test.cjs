const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { parseLinks, resolveTarget, relationsOf } = require('../electron/relations.cjs')
const { createProjectTools } = require('../electron/project-tools.cjs')

function project(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-rel-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), content)
  }
  return root
}

test('relazioni: link, definizioni e parole che li qualificano; codice e immagini non contano', () => {
  const links = parseLinks('Status: Accepted · Builds on [1](0001.md), [2](0002.md) and [3](0003.md)\n**Supersedes:** ADR [4](0004.md)\nVedi [qui](<a b.md> "t") ![img](i.png) `[no](no.md)`\n```\n[no](no.md)\n```\n[ref]: ../x.md\nSuperseded by ADR 0012\nsupera molto [bene](b.md)\n')
  assert.deepEqual(links.map((link) => [link.target ?? link.number, link.kind]), [['0001.md', 'builds-on'], ['0002.md', 'builds-on'], ['0003.md', 'builds-on'], ['0004.md', 'supersedes'], ['a b.md', 'link'], ['../x.md', 'link'], [12, 'superseded-by'], ['b.md', 'link']])
})

test('relazioni: applica ed eccezione', () => {
  const links = parseLinks('Exception to [4](4.md), point 3\nApplies [5](5.md)\nSi applica [6](6.md)\n')
  assert.deepEqual(links.map((link) => link.kind), ['exception-to', 'applies', 'applies'])
})

test('relazioni: indirizzi relativi, dalla radice, con ancora; web e fuori progetto si ignorano', () => {
  assert.equal(resolveTarget('docs/a.md', 'b%20c.md#x'), 'docs/b c.md')
  assert.equal(resolveTarget('docs/a.md', '../src/m.js'), 'src/m.js')
  assert.equal(resolveTarget('docs/a.md', '/README.md'), 'README.md')
  for (const target of ['https://x.it/a.md', 'mailto:a@b.it', '#qui', '../../fuori.md', '//host/x']) assert.equal(resolveTarget('docs/a.md', target), null)
})

test('relazioni: in uscita, in entrata, memorie, link rotti e cartelle escluse', (t) => {
  const root = project(t, {
    'adr/0001-uno.md': 'Status: Superseded by ADR 0002\n',
    'adr/0002-due.md': 'Supersedes [uno](0001-uno.md)\n\n[manca](manca.md) [codice](../src/a.js)\n',
    'src/a.js': '',
    'nota.md': '[uno](adr/0001-uno.md)\n',
    'vecchio/v.md': '[uno](../adr/0001-uno.md)\n',
    '.ow/folders.json': JSON.stringify([{ path: 'vecchio', marks: ['excluded'] }]),
  })
  const memories = [{ id: 'm', text: 'x', author: 'ai', files: ['adr/0001-uno.md'] }]
  const one = relationsOf(root, 'adr/0001-uno.md', { memories })
  assert.deepEqual(one.links.map((item) => [item.path, item.kind]), [['adr/0002-due.md', 'superseded-by']])
  assert.deepEqual(one.backlinks.map((item) => [item.path, item.kind]).sort(), [['adr/0002-due.md', 'supersedes'], ['nota.md', 'link'], ['vecchio/v.md', 'link']])
  assert.equal(one.memories.length, 1)
  assert.deepEqual(relationsOf(root, 'adr/0002-due.md').links.map((item) => [item.path, Boolean(item.missing)]), [['adr/0001-uno.md', false], ['adr/manca.md', true], ['src/a.js', false]])
  const tools = createProjectTools({ getProjectPath: () => root, readDocument: async () => '' })
  const text = tools.related('adr/0001-uno.md', { memories })
  assert.doesNotMatch(text, /vecchio/)
  assert.match(text, /is superseded by adr\/0002-due\.md/)
  assert.match(tools.related('adr/manca.md'), /does not exist[\s\S]*adr\/0002-due\.md:3 links here/)
  assert.throws(() => tools.related('../x.md'))
  assert.throws(() => tools.related(''))
  // Un file cambiato si rilegge.
  fs.writeFileSync(path.join(root, 'nota.md'), 'niente più link, solo testo\n')
  assert.ok(!relationsOf(root, 'adr/0001-uno.md').backlinks.some((item) => item.path === 'nota.md'))
})
