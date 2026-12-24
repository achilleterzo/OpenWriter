const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { isTempName, isTempFile, TEMP_PREFIX } = require('../electron/temp-files.cjs')
const { createReferencesStore } = require('../electron/project-references.cjs')

test('i file temporanei si riconoscono dal prefisso temp~', () => {
  assert.equal(TEMP_PREFIX, 'temp~')
  assert.equal(isTempName('temp~bozza.md'), true)
  assert.equal(isTempFile(path.join('cartella', 'temp~esportazione.pdf')), true)
  // Il prefisso da solo, o un nome che lo contiene in mezzo, non vale.
  assert.equal(isTempName('temp~'), false)
  assert.equal(isTempName('bozza-temp~.md'), false)
  assert.equal(isTempName('Temp~bozza.md'), false)
  assert.equal(isTempName('temp-bozza.md'), false)
  assert.equal(isTempName(''), false)
  assert.equal(isTempFile(undefined), false)
  // Conta il nome del file, non una cartella del percorso.
  assert.equal(isTempFile(path.join('temp~lavoro', 'documento.md')), false)
})

function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-refs-'))
  const project = path.join(root, 'progetto')
  const exports = path.join(root, 'esportazioni')
  const other = path.join(root, 'altra')
  for (const directory of [project, exports, other]) fs.mkdirSync(directory, { recursive: true })
  return { root, project, exports, other, store: createReferencesStore({ getProjectPath: () => project }) }
}

test('un riferimento provvisorio è segnalato, si può tenere e sparisce alla chiusura se non tenuto', () => {
  const { project, exports, other, store } = workspace()
  store.add(other)
  const list = store.add(exports, { provisional: true })
  const provisional = list.find((item) => item.path === exports)
  assert.equal(provisional.provisional, true)
  assert.equal(list.find((item) => item.path === other).provisional, undefined)
  assert.ok(fs.existsSync(path.join(project, '.ow', 'references.json')))

  // Chiusura: solo il provvisorio esce, e la risposta dice quale (per ripulirne l'indice).
  const removed = store.clearProvisional()
  assert.deepEqual(removed.map((item) => item.path), [exports])
  assert.deepEqual(store.list().map((item) => item.path), [other])
  assert.deepEqual(store.clearProvisional(), [])
})

test('un riferimento provvisorio tenuto resta dopo la chiusura', () => {
  const { exports, store } = workspace()
  const [added] = store.add(exports, { provisional: true })
  const kept = store.keep(added.name)
  assert.equal(kept[0].provisional, undefined)
  assert.deepEqual(store.clearProvisional(), [])
  assert.deepEqual(store.list().map((item) => item.path), [exports])
  assert.throws(() => store.keep('inesistente'))
})

test('un percorso già collegato non diventa provvisorio e un riferimento fisso non si declassa', () => {
  const { exports, store } = workspace()
  store.add(exports)
  const again = store.add(exports, { provisional: true })
  assert.equal(again.length, 1)
  assert.equal(again[0].provisional, undefined)
})

test('un file temporaneo dentro una cartella provvisoria si legge come @sigla/…', () => {
  const { exports, store } = workspace()
  fs.writeFileSync(path.join(exports, 'temp~export.txt'), 'x')
  const [added] = store.add(exports, { provisional: true })
  const resolved = store.resolve(`@${added.name}/temp~export.txt`)
  assert.equal(resolved.root, exports)
  assert.equal(resolved.relative, 'temp~export.txt')
})
