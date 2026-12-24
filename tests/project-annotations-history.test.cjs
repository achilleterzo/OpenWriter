const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { createProjectFile } = require('../electron/project-file.cjs')
const { diskConflict, writeDocument } = require('../electron/document-write.cjs')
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

test('mantiene 100 versioni, conserva la manuale più vecchia e scarta la prima automatica', () => {
  const fixture = projectFixture()
  try {
    const { projectFile, document } = fixture
    const manual = projectFile.addVersion(document, 'manuale', { label: 'Punto importante' })
    const firstAuto = projectFile.addVersion(document, 'auto-0', { auto: true })
    const secondAuto = projectFile.addVersion(document, 'auto-1', { auto: true })
    for (let index = 2; index < 99; index += 1) projectFile.addVersion(document, `auto-${index}`, { auto: true })
    const lastAuto = projectFile.addVersion(document, 'auto-99', { auto: true })

    const versions = projectFile.listVersions(document).versions
    assert.equal(versions.length, 100)
    assert.ok(versions.some((version) => version.id === manual))
    assert.equal(projectFile.getVersion(document, manual), 'manuale')
    assert.equal(versions.filter((version) => version.auto).length, 99)
    assert.equal(versions.some((version) => version.id === firstAuto), false)
    assert.equal(projectFile.getVersion(document, secondAuto), 'auto-1')
    assert.equal(projectFile.getVersion(document, lastAuto), 'auto-99')
    assert.equal(fs.existsSync(path.join(fixture.root, '.ow', 'history', 'chapters', 'intro.md', `${firstAuto}.md`)), false)
  } finally { fixture.cleanup() }
})

test('cancella una versione senza toccare le altre e rimuove la cronologia vuota', () => {
  const fixture = projectFixture()
  try {
    const { projectFile, document, root } = fixture
    const first = projectFile.addVersion(document, 'prima')
    const second = projectFile.addVersion(document, 'seconda')
    const historyDirectory = path.join(root, '.ow', 'history', 'chapters', 'intro.md')

    assert.equal(projectFile.deleteVersion(document, first), true)
    assert.deepEqual(projectFile.listVersions(document).versions.map((version) => version.id), [second])
    assert.equal(projectFile.getVersion(document, second), 'seconda')
    assert.equal(fs.existsSync(path.join(historyDirectory, `${first}.md`)), false)
    assert.equal(projectFile.deleteVersion(document, 'missing-version'), false)
    assert.deepEqual(projectFile.listVersions(document).versions.map((version) => version.id), [second])

    assert.equal(projectFile.deleteVersion(document, second), true)
    assert.equal(fs.existsSync(historyDirectory), false)
    assert.equal(projectFile.listVersions(document).versions.length, 0)
  } finally { fixture.cleanup() }
})

test('skips consecutive automatic versions with identical text', () => {
  const fixture = projectFixture()
  try {
    const { projectFile, document } = fixture
    const first = projectFile.addVersion(document, 'prima', { auto: true })
    const second = projectFile.addVersion(document, 'prima', { auto: true })
    assert.ok(first)
    assert.equal(second, null)
    assert.deepEqual(projectFile.listVersions(document).versions.map(({ id }) => id), [first])
  } finally { fixture.cleanup() }
})

test('keeps the external text after saving local edits into a full automatic history', () => {
  const fixture = projectFixture()
  try {
    const { projectFile, document } = fixture
    const base = fs.readFileSync(document, 'utf8')
    for (let index = 0; index < 99; index += 1) projectFile.addVersion(document, String(index), { auto: true })
    projectFile.addVersion(document, base, { auto: true })

    const external = '# Outside edit\n'
    const local = '# Editor text\n'
    fs.writeFileSync(document, external)
    const conflict = diskConflict(document, base, local)
    assert.equal(conflict, external)
    // After reviewing and rejecting the outside edit, the editor knows the new disk content.
    assert.equal(diskConflict(document, conflict, local), null)
    writeDocument(document, local, {
      keepPrevious: (previous) => projectFile.addVersion(document, previous, { auto: true }),
    })
    projectFile.addVersion(document, local, { auto: true })

    assert.equal(fs.readFileSync(document, 'utf8'), local)
    const { versions } = projectFile.listVersions(document)
    assert.equal(versions.length, 100)
    assert.equal(projectFile.getVersion(document, versions[0].id), local)
    assert.equal(projectFile.getVersion(document, versions[1].id), external)
  } finally { fixture.cleanup() }
})

test('sposta cronologia, note e segnalibri quando il documento cambia nome', () => {
  const fixture = projectFixture()
  try {
    const { projectFile, notes, bookmarks, root, document } = fixture
    const renamed = path.join(root, 'chapters', 'opening.md')
    const version = projectFile.addVersion(document, 'testo')
    const note = notes.add(document, { quote: 'testo', body: 'Controllare' })
    const bookmark = bookmarks.add(document, { name: 'inizio', quote: 'testo' })
    fs.renameSync(document, renamed)

    assert.equal(projectFile.moveHistory(document, renamed), true)
    assert.equal(notes.move(document, renamed), true)
    assert.equal(bookmarks.move(document, renamed), true)
    assert.equal(projectFile.listVersions(renamed).versions.length, 1)
    assert.equal(projectFile.getVersion(renamed, version), 'testo')
    assert.equal(notes.list(renamed)[0].id, note.id)
    assert.equal(bookmarks.list(renamed)[0].id, bookmark.id)
    assert.equal(projectFile.listVersions(document).versions.length, 0)
    assert.deepEqual(notes.list(document), [])
    assert.deepEqual(bookmarks.list(document), [])
  } finally { fixture.cleanup() }
})

for (const damaged of ['{}', '[{"id":']) {
  test('rejects reads and writes without replacing damaged stores: ' + damaged, () => {
    const fixture = projectFixture()
    try {
      const { projectFile, notes, bookmarks, root, document } = fixture
      const version = projectFile.addVersion(document, 'testo')
      notes.add(document, { quote: 'testo' })
      bookmarks.add(document, { quote: 'testo' })
      const historyIndex = path.join(root, '.ow', 'history', 'chapters', 'intro.md', 'index.json')
      const notesFile = path.join(root, '.ow', 'notes', 'chapters', 'intro.md.json')
      const bookmarksFile = path.join(root, '.ow', 'bookmarks', 'chapters', 'intro.md.json')
      const historyDirectory = path.dirname(historyIndex)
      const files = fs.readdirSync(historyDirectory).sort()
      for (const file of [historyIndex, notesFile, bookmarksFile]) fs.writeFileSync(file, damaged)

      assert.throws(() => projectFile.listVersions(document), /index\.json is not valid JSON/)
      assert.throws(() => notes.list(document), /intro\.md\.json is not valid JSON/)
      assert.throws(() => bookmarks.list(document), /intro\.md\.json is not valid JSON/)
      assert.throws(() => projectFile.addVersion(document, 'new text'), /index\.json is not valid JSON/)
      assert.throws(() => projectFile.deleteVersion(document, version), /index\.json is not valid JSON/)
      assert.throws(() => notes.add(document, { quote: 'Intro' }), /intro\.md\.json is not valid JSON/)
      assert.throws(() => bookmarks.add(document, { quote: 'Intro' }), /intro\.md\.json is not valid JSON/)
      for (const file of [historyIndex, notesFile, bookmarksFile]) assert.equal(fs.readFileSync(file, 'utf8'), damaged)
      assert.deepEqual(fs.readdirSync(historyDirectory).sort(), files)
      assert.equal(fs.readFileSync(path.join(historyDirectory, version + '.md'), 'utf8'), 'testo')
    } finally { fixture.cleanup() }
  })
}
