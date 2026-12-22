const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createMemoryStore } = require('../electron/memory-store.cjs')
const { outdatedDecision, markOutdated } = require('../electron/decision-status.cjs')
const { formatKnowledgeResults } = require('../electron/knowledge-service.cjs')

function folder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-old-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test('memoria: una voce superata resta nello storico, con quando e da chi, e torna valida', (t) => {
  const root = folder(t)
  const store = createMemoryStore({ getProjectPath: () => root })
  const old = store.add({ text: 'Si consegna venerdì', author: 'ai' })
  const next = store.add({ text: 'Si consegna lunedì', author: 'ai', supersedes: old.id })
  const [first, second] = store.list()
  assert.equal(first.status, 'superseded')
  assert.equal(first.supersededBy, next.id)
  assert.ok(first.supersededAt)
  assert.equal(first.text, 'Si consegna venerdì')
  assert.equal(second.status, undefined)
  const restored = store.update(old.id, { status: 'current' })
  assert.deepEqual([restored.status, restored.supersededAt, restored.supersededBy], [undefined, undefined, undefined])
  assert.throws(() => store.add({ text: 'x', supersedes: 'non-esiste' }))
  assert.equal(store.list().length, 2)
})

test('memoria: il tetto conta solo le voci valide', (t) => {
  const root = folder(t)
  fs.mkdirSync(path.join(root, '.ow'))
  fs.writeFileSync(path.join(root, '.ow', 'memory.json'), JSON.stringify(Array.from({ length: 300 }, (_, index) => ({ id: String(index), text: 'x', files: [] }))))
  const store = createMemoryStore({ getProjectPath: () => root })
  assert.throws(() => store.add({ text: 'una in più' }))
  store.add({ text: 'al posto della prima', supersedes: '0' })
  assert.throws(() => store.add({ text: 'ancora una' }))
  store.update('1', { status: 'superseded' })
  store.add({ text: 'ora c\'è posto' })
})

test('ADR: lo stato superato o deprecato si legge dall\'intestazione', () => {
  const state = (text) => outdatedDecision(text)?.state || null
  assert.equal(state('# 1\n\nStatus: Superseded by [0012](0012-x.md) · 2026-01-01\n'), 'superseded')
  assert.equal(state('# 1\n\n## Status\n\nDeprecated\n'), 'deprecated')
  assert.equal(state('---\nstatus: "superseded"\n---\n# 1\n'), 'superseded')
  assert.equal(state('- **Stato**: Superata da 0003\n'), 'superseded')
  assert.equal(state('**Status:** Accepted, superseded by 0009\n'), 'superseded')
  assert.equal(state('Status: Accepted · 2026-12-15 · Postulate\n'), null)
  assert.equal(state('- **Status**: `Proposed`, `Accepted`, `Superseded by NNNN` or `Deprecated`.\n'), null)
  assert.equal(state('# Formato\n\n```\nStatus: Superseded by 2\n```\n'), null)
  assert.equal(state('# Testo\n\nNiente stato.\n'), null)
})

test('ADR: nelle ricerche le decisioni superate delle cartelle ADR vanno in fondo, segnalate', (t) => {
  const root = folder(t)
  fs.mkdirSync(path.join(root, 'adr'))
  fs.writeFileSync(path.join(root, 'adr', '1.md'), 'Status: Superseded by 2\n')
  fs.writeFileSync(path.join(root, 'adr', '2.md'), 'Status: Accepted\n')
  fs.writeFileSync(path.join(root, 'nota.md'), 'Status: Superseded by 2\n')
  const results = ['adr/1.md', 'adr/2.md', 'nota.md'].map((file) => ({ path: file, startLine: 1, endLine: 1, snippet: 'x' }))
  const marked = markOutdated(results, (entry) => ({ root, relative: entry.path, folders: ['adr'] }))
  assert.deepEqual(marked.map((entry) => [entry.path, entry.outdated?.state]), [['adr/2.md', undefined], ['nota.md', undefined], ['adr/1.md', 'superseded']])
  const text = formatKnowledgeResults('x', { mode: 'and', results: marked }, { files: 3 })
  assert.match(text, /3\. adr\/1\.md:1-1\n {3}NOT CURRENT: this decision is superseded/)
})

test('memoria: una proposta non vale finché non è confermata; scartata non ritorna', (t) => {
  const root = folder(t)
  const store = createMemoryStore({ getProjectPath: () => root })
  const old = store.add({ text: 'Si consegna venerdì', author: 'user' })
  const { entry } = store.propose({ text: 'Si consegna lunedì', author: 'ai', supersedes: old.id, source: 'c1:d1' })
  assert.equal(entry.status, 'proposed')
  assert.equal(entry.replaces, old.id)
  assert.equal(store.list()[0].status, undefined, 'la vecchia resta valida finché la proposta non è confermata')
  assert.ok(store.propose({ text: '  si CONSEGNA   lunedì ' }).duplicate)
  assert.ok(store.propose({ text: 'riscritta dal modello', source: 'c1:d1' }).duplicate)
  const accepted = store.update(entry.id, { status: 'current' })
  assert.deepEqual([accepted.status, accepted.replaces], [undefined, undefined])
  assert.deepEqual([store.list()[0].status, store.list()[0].supersededBy], ['superseded', entry.id])
  const other = store.propose({ text: 'Il lettore è esperto' }).entry
  store.update(other.id, { status: 'rejected' })
  assert.equal(store.propose({ text: 'Il lettore è esperto' }).duplicate.status, 'rejected')
})

test('memoria: le proposte in attesa hanno un tetto e non tolgono posto alle voci valide', (t) => {
  const root = folder(t)
  const store = createMemoryStore({ getProjectPath: () => root })
  for (let index = 0; index < 30; index += 1) store.propose({ text: `proposta ${index}` })
  assert.throws(() => store.propose({ text: 'una di troppo' }))
  store.add({ text: 'voce valida' })
  assert.equal(store.list().filter((entry) => !entry.status).length, 1)
})

test('ricerca della Home: unendo domanda e sinonimi le decisioni superate restano in fondo anche se più pertinenti', () => {
  const { mergeSearches } = require('../electron/search-merge.cjs')
  const hit = (file, relevance, extra = {}) => ({ project: 'p', file, startLine: 1, relevance, ...extra })
  const merged = mergeSearches([{ term: 'a', original: true, results: [hit('old.md', 0.95, { outdated: { state: 'superseded' } }), hit('new.md', 0.5)] }, { term: 'b', original: false, results: [hit('other.md', 0.9)] }])
  assert.deepEqual(merged.map((entry) => entry.file), ['other.md', 'new.md', 'old.md'])
})
