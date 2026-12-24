const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { createProjectFile } = require('../electron/project-file.cjs')
const { createNotesStore } = require('../electron/notes-store.cjs')
const { createBookmarksStore } = require('../electron/bookmarks-store.cjs')

function projectFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openwriter-history-'))
  const document = path.join(root, 'chapters', 'intro.md')
  fs.mkdirSync(path.dirname(document), { recursive: true })
  fs.writeFileSync(document, '# Intro\n')
  const getProjectPath = () => root
  const getMainPath = () => null
  return {
    root,
    document,
    projectFile: createProjectFile({ getProjectPath, getMainPath }),
    notes: createNotesStore({ getProjectPath, getMainPath }),
    bookmarks: createBookmarksStore({ getProjectPath, getMainPath }),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  }
}

test('mantiene 100 versioni e conserva le manuali quando elimina le automatiche più vecchie', () => {
  const fixture = projectFixture()
  try {
    const { projectFile, document } = fixture
    for (let index = 0; index < 99; index += 1) projectFile.addVersion(document, `auto-${index}`, { auto: true })
    const manual = projectFile.addVersion(document, 'manuale', { label: 'Punto importante' })
    projectFile.addVersion(document, 'auto-99', { auto: true })

    const versions = projectFile.listVersions(document).versions
    assert.equal(versions.length, 100)
    assert.ok(versions.some((version) => version.id === manual))
    assert.equal(projectFile.getVersion(document, manual), 'manuale')
    assert.equal(versions.filter((version) => version.auto).length, 99)
  } finally { fixture.cleanup() }
})

test('non scarta una copia automatica se il testo è cambiato fuori dall’app', () => {
  const fixture = projectFixture()
  try {
    const { projectFile, document } = fixture
    const first = projectFile.addVersion(document, 'prima', { auto: true })
    const second = projectFile.addVersion(document, 'prima', { auto: true })
    const third = projectFile.addVersion(document, 'modificata fuori', { auto: true })

    assert.ok(first)
    assert.equal(second, null)
    assert.ok(third)
    assert.equal(projectFile.getVersion(document, third), 'modificata fuori')
    assert.equal(projectFile.listVersions(document).versions.length, 2)
  } finally { fixture.cleanup() }
})

test('sposta cronologia, note e segnalibri quando il documento cambia nome', () => {
  const fixture = projectFixture()
  try {
    const { projectFile, notes, bookmarks, root, document } = fixture
    const renamed = path.join(root, 'chapters', 'opening.md')
    projectFile.addVersion(document, 'testo')
    const note = notes.add(document, { quote: 'testo', body: 'Controllare' })
    const bookmark = bookmarks.add(document, { name: 'inizio', quote: 'testo' })
    fs.renameSync(document, renamed)

    assert.equal(projectFile.moveHistory(document, renamed), true)
    assert.equal(notes.move(document, renamed), true)
    assert.equal(bookmarks.move(document, renamed), true)
    assert.equal(projectFile.listVersions(renamed).versions.length, 1)
    assert.equal(notes.list(renamed)[0].id, note.id)
    assert.equal(bookmarks.list(renamed)[0].id, bookmark.id)
    assert.equal(projectFile.listVersions(document).versions.length, 0)
    assert.deepEqual(notes.list(document), [])
    assert.deepEqual(bookmarks.list(document), [])
  } finally { fixture.cleanup() }
})

test('rifiuta file di indice rovinati senza cancellare dati', () => {
  const fixture = projectFixture()
  try {
    const { projectFile, notes, bookmarks, root, document } = fixture
    projectFile.addVersion(document, 'testo')
    notes.add(document, { quote: 'testo' })
    bookmarks.add(document, { quote: 'testo' })
    const historyIndex = path.join(root, '.ow', 'history', 'chapters', 'intro.md', 'index.json')
    const notesFile = path.join(root, '.ow', 'notes', 'chapters', 'intro.md.json')
    const bookmarksFile = path.join(root, '.ow', 'bookmarks', 'chapters', 'intro.md.json')
    for (const file of [historyIndex, notesFile, bookmarksFile]) fs.writeFileSync(file, '{}')

    assert.throws(() => projectFile.listVersions(document), /index\.json is not valid JSON/)
    assert.throws(() => notes.list(document), /intro\.md\.json is not valid JSON/)
    assert.throws(() => bookmarks.list(document), /intro\.md\.json is not valid JSON/)
    assert.equal(fs.readFileSync(historyIndex, 'utf8'), '{}')
    assert.equal(fs.readFileSync(notesFile, 'utf8'), '{}')
    assert.equal(fs.readFileSync(bookmarksFile, 'utf8'), '{}')
  } finally { fixture.cleanup() }
})
