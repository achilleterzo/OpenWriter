const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { writeDocument, diskConflict } = require('../electron/document-write.cjs')

const directory = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ow-write-'))

test('a failed disk read blocks replacement even before the previous text is known', (t) => {
  const dir = directory()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'a.md')
  fs.writeFileSync(file, 'outside')
  t.mock.method(fs, 'readFileSync', () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }) })
  assert.throws(() => writeDocument(file, 'editor', { mustKeepPrevious: true }), { code: 'EXTERNAL_BACKUP_FAILED' })
  t.mock.restoreAll()
  assert.equal(fs.readFileSync(file, 'utf8'), 'outside')
})

test('scrittura documento: un file nuovo si crea senza versione precedente e senza file temporanei', () => {
  const dir = directory()
  const file = path.join(dir, 'a.md')
  const kept = []
  writeDocument(file, 'ciao', { keepPrevious: (text) => kept.push(text) })
  assert.equal(fs.readFileSync(file, 'utf8'), 'ciao')
  assert.deepEqual(kept, [])
  assert.deepEqual(fs.readdirSync(dir), ['a.md'])
})

test('scrittura documento: il contenuto diverso su disco (modifica esterna) passa a keepPrevious prima di essere sovrascritto', () => {
  const dir = directory()
  const file = path.join(dir, 'a.md')
  fs.writeFileSync(file, 'modifica fatta da un agente')
  const kept = []
  writeDocument(file, 'testo dell\'editor', { keepPrevious: (text) => kept.push(text) })
  assert.deepEqual(kept, ['modifica fatta da un agente'])
  assert.equal(fs.readFileSync(file, 'utf8'), 'testo dell\'editor')
})

test('scrittura documento: se il file coincide con il testo da scrivere non c\'è nulla da conservare', () => {
  const dir = directory()
  const file = path.join(dir, 'a.md')
  fs.writeFileSync(file, 'uguale')
  const kept = []
  writeDocument(file, 'uguale', { keepPrevious: (text) => kept.push(text) })
  assert.deepEqual(kept, [])
})

test('scrittura documento: un errore della copia esterna ferma il salvataggio e lascia il file intatto', () => {
  const dir = directory()
  const file = path.join(dir, 'a.md')
  fs.writeFileSync(file, 'vecchio')
  assert.throws(
    () => writeDocument(file, 'nuovo', { keepPrevious: () => { throw new Error('cronologia rotta') }, expectedContent: 'base' }),
    (error) => error.code === 'EXTERNAL_BACKUP_FAILED',
  )
  assert.equal(fs.readFileSync(file, 'utf8'), 'vecchio')
})

test('scrittura documento: un errore della versione automatica ordinaria non ferma il salvataggio', () => {
  const dir = directory()
  const file = path.join(dir, 'a.md')
  fs.writeFileSync(file, 'vecchio')
  const original = console.error
  console.error = () => {}
  try { writeDocument(file, 'nuovo', { keepPrevious: () => { throw new Error('cronologia rotta') }, expectedContent: 'vecchio' }) } finally { console.error = original }
  assert.equal(fs.readFileSync(file, 'utf8'), 'nuovo')
})

test('scrittura documento: con versioni spente la copia esterna viene comunque richiesta', () => {
  const dir = directory()
  const file = path.join(dir, 'a.md')
  fs.writeFileSync(file, 'vecchio')
  const kept = []
  writeDocument(file, 'nuovo', { keepPrevious: (text) => kept.push(text), expectedContent: 'base' })
  assert.deepEqual(kept, ['vecchio'])
  assert.equal(fs.readFileSync(file, 'utf8'), 'nuovo')
})

test('scrittura documento: una base sconosciuta tratta il contenuto esistente come esterno', () => {
  const dir = directory()
  const file = path.join(dir, 'a.md')
  fs.writeFileSync(file, 'testo trovato sul disco')
  const kept = []
  writeDocument(file, 'testo dell\'editor', { keepPrevious: (text) => kept.push(text) })
  assert.deepEqual(kept, ['testo trovato sul disco'])
  assert.equal(fs.readFileSync(file, 'utf8'), 'testo dell\'editor')
})

test('scrittura documento: una copia obbligatoria senza cronologia ferma il salvataggio', () => {
  const dir = directory()
  const file = path.join(dir, 'a.md')
  fs.writeFileSync(file, 'modifica esterna')
  assert.throws(
    () => writeDocument(file, "testo dell'editor", { mustKeepPrevious: true }),
    (error) => error.code === 'EXTERNAL_BACKUP_FAILED',
  )
  assert.equal(fs.readFileSync(file, 'utf8'), 'modifica esterna')
})

test('scrittura documento: un collegamento simbolico resta tale e si aggiorna il file vero', (context) => {
  const dir = directory()
  const real = path.join(dir, 'vero.md')
  const link = path.join(dir, 'collegamento.md')
  fs.writeFileSync(real, 'vecchio')
  try { fs.symlinkSync(real, link) } catch { return context.skip('collegamenti simbolici non permessi qui') }
  writeDocument(link, 'nuovo')
  assert.ok(fs.lstatSync(link).isSymbolicLink())
  assert.equal(fs.readFileSync(real, 'utf8'), 'nuovo')
})

test('conflitto sul disco: il file è come l\'app crede, o come ciò che si scrive, o non c\'è: nessun conflitto', () => {
  const dir = directory()
  const file = path.join(dir, 'a.md')
  fs.writeFileSync(file, 'base')
  assert.equal(diskConflict(file, 'base', 'nuovo'), null)
  assert.equal(diskConflict(file, 'altra base', 'base'), null, 'il disco coincide già con ciò che si scrive')
  assert.equal(diskConflict(path.join(dir, 'manca.md'), 'base', 'nuovo'), null)
  assert.equal(diskConflict(file, undefined, 'nuovo'), null, 'senza base non si può confrontare')
})

test('conflitto sul disco: un file diverso dalla base e da ciò che si scrive torna al chiamante con il suo testo', () => {
  const dir = directory()
  const file = path.join(dir, 'a.md')
  fs.writeFileSync(file, 'modifica di un agente')
  assert.equal(diskConflict(file, 'base', 'testo dell\'editor'), 'modifica di un agente')
})
