const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createFolderMarksStore, excludedFolders, activeExclusions, searchLabel, labelledFolders, describeMarks, markFolder } = require('../electron/folder-marks.cjs')
const { createProjectTools } = require('../electron/project-tools.cjs')
const { formatSearch } = require('../electron/project-search.cjs')
const { createKnowledgeIndex, isAvailable } = require('../electron/knowledge-index.cjs')

function project(t, folders = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-marks-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const folder of folders) fs.mkdirSync(path.join(root, folder), { recursive: true })
  return { root, store: createFolderMarksStore({ getProjectPath: () => root }) }
}

test('folder-marks: si accendono e si spengono, più di uno per cartella, mai fuori dal progetto', (t) => {
  const { root, store } = project(t, ['docs/adr'])
  assert.deepEqual(store.set(path.join(root, 'docs', 'adr'), 'adr', true), ['adr'])
  assert.deepEqual(store.set('docs/adr', 'documentation', true), ['documentation', 'adr'])
  assert.deepEqual(store.list(), [{ path: 'docs/adr', marks: ['documentation', 'adr'], missing: false }])
  store.set('docs/adr', 'adr', false)
  store.set('docs/adr', 'documentation', false)
  assert.deepEqual(store.list(), [])
  assert.throws(() => store.set('../altro', 'adr', true))
  assert.throws(() => store.set('docs', 'inventato', true))
})

test('folder-marks: la cartella di un sotto-progetto sta nella sua .ow e si vede dal progetto', (t) => {
  const { root, store } = project(t, ['sub/.ow', 'sub/old'])
  store.set('sub/old', 'excluded', true)
  assert.ok(fs.existsSync(path.join(root, 'sub', '.ow', 'folders.json')))
  assert.deepEqual(excludedFolders(root), ['sub/old'])
  assert.deepEqual(excludedFolders(path.join(root, 'sub')), ['old'])
})

test('folder-marks: i segni seguono la cartella rinominata, con le sottocartelle', (t) => {
  const { root, store } = project(t, ['a/b'])
  store.set('a', 'documentation', true)
  store.set('a/b', 'excluded', true)
  fs.renameSync(path.join(root, 'a'), path.join(root, 'z'))
  store.relocate(path.join(root, 'a'), path.join(root, 'z'))
  assert.deepEqual(store.list().map((entry) => [entry.path, entry.marks, entry.missing]), [['z', ['documentation'], false], ['z/b', ['excluded'], false]])
})

test('folder-marks: indicare una cartella esclusa la cerca; il testo per l\'assistente dice cosa resta fuori', () => {
  assert.deepEqual(activeExclusions(['old', 'x/y'], ''), ['old', 'x/y'])
  assert.deepEqual(activeExclusions(['old', 'x/y'], 'old/2020'), ['x/y'])
  assert.deepEqual(activeExclusions(['old'], 'older'), ['old'])
  assert.equal(describeMarks([]), '')
  assert.match(describeMarks([{ path: 'old', marks: ['excluded'], missing: false }]), /old\/: EXCLUDED from search/)
})

test('folder-marks: la ricerca nei file salta le cartelle escluse, salvo indicandole', async (t) => {
  const { root, store } = project(t, ['old', 'older'])
  for (const file of ['a.md', 'old/b.md', 'older/c.md']) fs.writeFileSync(path.join(root, file), 'parola\n')
  store.set('old', 'excluded', true)
  const tools = createProjectTools({ getProjectPath: () => root, readDocument: async () => ({ content: '' }) })
  const found = await tools.search({ pattern: 'parola' })
  assert.deepEqual(found.results.map((entry) => entry.path).sort(), ['a.md', 'older/c.md'])
  assert.match(formatSearch(found), /excluded from search were skipped: old/)
  assert.deepEqual((await tools.search({ pattern: 'parola', path: 'old' })).results.map((entry) => entry.path), ['old/b.md'])
})

test('folder-marks: la ricerca sull\'indice lascia fuori le cartelle escluse solo nel loro progetto', { skip: !isAvailable() }, (t) => {
  const { root } = project(t)
  const index = createKnowledgeIndex({ file: path.join(root, 'k.db') })
  try {
    for (const name of ['p1', 'p2']) for (const file of ['a.md', 'old_x/b.md', 'oldAx/c.md']) index.indexFile(name, file, 'parola importante\n')
    const paths = (options) => index.search(['p1', 'p2'], 'parola', { limit: 20, ...options }).results.map((entry) => `${entry.project}:${entry.path}`).sort()
    assert.equal(paths({}).length, 6)
    // "_" è un carattere come gli altri: escludere old_x non toglie oldAx.
    assert.deepEqual(paths({ exclude: { p1: ['old_x'] } }), ['p1:a.md', 'p1:oldAx/c.md', 'p2:a.md', 'p2:oldAx/c.md', 'p2:old_x/b.md'])
  } finally { index.close() }
})

test('folder-marks: l\'etichetta raccoglie le cartelle segnate, senza doppioni, e rifiuta i nomi sconosciuti', (t) => {
  const { root, store } = project(t, ['docs/adr', 'note'])
  store.set('docs', 'documentation', true)
  store.set('docs/adr', 'documentation', true)
  store.set('note', 'adr', true)
  assert.deepEqual(labelledFolders(root, 'documentation'), ['docs'])
  assert.deepEqual(labelledFolders(root, 'adr'), ['note'])
  assert.equal(searchLabel(' ADR '), 'adr')
  assert.equal(searchLabel(undefined), '')
  assert.throws(() => searchLabel('excluded'))
})

test('folder-marks: la ricerca nei file per etichetta, con percorso, codice ed esclusioni', async (t) => {
  const { root, store } = project(t, ['docs/old', 'src'])
  for (const file of ['a.md', 'docs/b.md', 'docs/old/c.md', 'src/d.js']) fs.writeFileSync(path.join(root, file), 'parola\n')
  const tools = createProjectTools({ getProjectPath: () => root, readDocument: async () => ({ content: '' }) })
  const paths = async (options) => (await tools.search({ pattern: 'parola', ...options })).results.map((entry) => entry.path).sort()
  await assert.rejects(tools.search({ pattern: 'parola', label: 'adr' }), /marked "adr"/)
  store.set('docs', 'documentation', true)
  store.set('src', 'source', true)
  store.set('docs/old', 'excluded', true)
  assert.deepEqual(await paths({ label: 'documentation' }), ['docs/b.md'])
  assert.deepEqual(await paths({ label: 'documentation', path: 'docs/old' }), ['docs/old/c.md'])
  assert.deepEqual(await paths({ label: 'documentation', path: 'src' }), [])
  assert.deepEqual(await paths({ label: 'source' }), ['src/d.js'])
})

test('folder-marks: la ricerca sull\'indice guarda solo le cartelle dell\'etichetta, progetto per progetto', { skip: !isAvailable() }, (t) => {
  const { root } = project(t)
  const index = createKnowledgeIndex({ file: path.join(root, 'k.db') })
  try {
    for (const name of ['p1', 'p2']) for (const file of ['a.md', 'adr/b.md', 'adr/old/c.md']) index.indexFile(name, file, 'parola importante\n')
    const paths = (options) => index.search(['p1', 'p2'], 'parola', { limit: 20, ...options }).results.map((entry) => `${entry.project}:${entry.path}`).sort()
    assert.deepEqual(paths({ include: { p1: ['adr'] } }), ['p1:adr/b.md', 'p1:adr/old/c.md'])
    assert.deepEqual(paths({ include: { p1: ['adr'], p2: ['adr'] }, exclude: { p1: ['adr/old'] } }), ['p1:adr/b.md', 'p2:adr/b.md', 'p2:adr/old/c.md'])
    assert.deepEqual(paths({ include: {} }), [])
  } finally { index.close() }
})

test('folder-marks: la radice si segna, vale per tutto il progetto e un sotto-progetto la tiene nella sua .ow', async (t) => {
  const { root, store } = project(t, ['docs', 'sub/.ow'])
  for (const file of ['a.md', 'docs/b.md', 'sub/c.md']) fs.writeFileSync(path.join(root, file), 'parola\n')
  const tools = createProjectTools({ getProjectPath: () => root, readDocument: async () => ({ content: '' }) })
  const paths = async (options) => (await tools.search({ pattern: 'parola', ...options })).results.map((entry) => entry.path).sort()
  assert.deepEqual(store.set(root, 'documentation', true), ['documentation'])
  assert.deepEqual(labelledFolders(root, 'documentation'), [''])
  assert.deepEqual(await paths({ label: 'documentation' }), ['a.md', 'docs/b.md', 'sub/c.md'])
  store.set(root, 'excluded', true)
  assert.deepEqual(await paths({}), [])
  assert.deepEqual(await paths({ path: 'docs' }), ['docs/b.md'])
  assert.match(describeMarks(store.list()), /the whole project/)
  store.set(root, 'excluded', false)
  store.set('sub', 'excluded', true)
  assert.ok(fs.existsSync(path.join(root, 'sub', '.ow', 'folders.json')))
  assert.deepEqual(excludedFolders(path.join(root, 'sub')), [''])
  assert.deepEqual(await paths({}), ['a.md', 'docs/b.md'])
  store.set('sub', 'excluded', false)
  assert.deepEqual(excludedFolders(path.join(root, 'sub')), [])
})

test('folder-marks: la radice nei filtri dell\'indice è il progetto intero', { skip: !isAvailable() }, (t) => {
  const { root } = project(t)
  const index = createKnowledgeIndex({ file: path.join(root, 'k.db') })
  try {
    for (const name of ['p1', 'p2']) for (const file of ['a.md', 'x/b.md']) index.indexFile(name, file, 'parola importante\n')
    const paths = (options) => index.search(['p1', 'p2'], 'parola', { limit: 20, ...options }).results.map((entry) => `${entry.project}:${entry.path}`).sort()
    assert.deepEqual(paths({ include: { p1: [''] } }), ['p1:a.md', 'p1:x/b.md'])
    assert.deepEqual(paths({ exclude: { p1: [''] } }), ['p2:a.md', 'p2:x/b.md'])
  } finally { index.close() }
})

test('folder-marks: ogni etichetta si cerca e dice all\'assistente come trattare la cartella', (t) => {
  const { root, store } = project(t, ['f'])
  for (const mark of ['design', 'bibliography', 'manuscript', 'sheets']) {
    assert.equal(searchLabel(mark), mark)
    store.set('f', mark, true)
    assert.deepEqual(labelledFolders(root, mark), ['f'])
  }
  const text = describeMarks(store.list())
  for (const expected of [/design:/, /cite the file/, /the manuscript/, /reference sheets/]) assert.match(text, expected)
  assert.doesNotMatch(text, /undefined/)
})

test('folder-marks: mark_folder aggiunge e toglie, anche sulla radice, e non lascia modifiche a metà', (t) => {
  const { root, store } = project(t, ['docs'])
  fs.writeFileSync(path.join(root, 'a.md'), 'x')
  assert.match(markFolder(store, { path: 'docs', marks: ['adr', 'design'] }), /marked: adr, design/)
  assert.match(markFolder(store, { path: '.', marks: 'manuscript' }), /project root is now marked: manuscript/)
  assert.match(markFolder(store, { path: 'docs', marks: ['excluded'] }), /left out of the searches/)
  assert.match(markFolder(store, { path: 'docs', marks: ['excluded'], remove: true }), /searched again/)
  assert.throws(() => markFolder(store, { path: 'docs', marks: ['sheets', 'boh'] }), /Unknown folder mark "boh"/)
  assert.throws(() => markFolder(store, { path: 'a.md', marks: ['adr'] }))
  assert.throws(() => markFolder(store, { path: 'manca', marks: ['adr'] }))
  assert.throws(() => markFolder(store, { path: '@altro', marks: ['adr'] }), /read-only/)
  assert.throws(() => markFolder(store, { path: '../x', marks: ['adr'] }))
  assert.deepEqual(store.list().map((entry) => [entry.path, entry.marks]).sort(), [['', ['manuscript']], ['docs', ['adr', 'design']]])
  fs.rmSync(path.join(root, 'docs'), { recursive: true })
  assert.match(markFolder(store, { path: 'docs', marks: ['adr', 'design'], remove: true }), /not marked/)
})
