const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createProjectFile } = require('../electron/project-file.cjs')
const { saveMarkdown, saveText, preserveReload } = require('../electron/document-save.cjs')

function fixture(t, project = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-save-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const history = createProjectFile({ getProjectPath: () => project ? root : null })
  if (project) {
    history.initialize()
    history.saveSettings({ options: { autoVersions: false } })
  }
  const file = path.join(root, 'outside.md')
  fs.writeFileSync(file, 'outside')
  return { file, history }
}

function latest(history, file) {
  const { versions } = history.listVersions(file)
  return history.getVersion(file, versions[0].id)
}

test('a conflict is recoverable before review and after retry with automatic versions off', (t) => {
  const { file, history } = fixture(t)
  assert.equal(history.autoVersionsEnabled(file), false)
  assert.deepEqual(saveMarkdown(history, file, 'editor', { expectedContent: 'base' }), { conflict: true, content: 'outside' })
  assert.equal(latest(history, file), 'outside')
  assert.equal(fs.readFileSync(file, 'utf8'), 'outside')
  assert.deepEqual(saveMarkdown(history, file, 'editor', { expectedContent: 'outside', returnContent: true }), { path: file, content: 'editor' })
  assert.equal(fs.readFileSync(file, 'utf8'), 'editor')
  assert.equal(latest(history, file), 'outside')
})

test('Save As, unknown bases and text saves keep the disk text with automatic versions off', (t) => {
  const { file, history } = fixture(t)
  assert.equal(saveMarkdown(history, file, 'first', {}), file)
  assert.equal(latest(history, file), 'outside')
  assert.equal(saveMarkdown(history, file, 'second', { saveAs: true, expectedContent: 'first' }), file)
  assert.equal(latest(history, file), 'first')
  assert.equal(saveText(history, file, 'third', { expectedText: 'old' }), file)
  assert.equal(latest(history, file), 'second')
  assert.equal(saveText(history, file, 'fourth', { saveAs: true, expectedText: 'third' }), file)
  assert.equal(latest(history, file), 'third')
})

test('a full manual history retains the outside copy even after the next automatic version', (t) => {
  const { file, history } = fixture(t)
  for (let i = 0; i < 100; i++) history.addVersion(file, String(i), { label: 'manual' })
  history.saveSettings({ options: { autoVersions: true } })
  assert.equal(saveMarkdown(history, file, 'new', {}), file)
  assert.equal(history.listVersions(file).versions.length, 100)
  assert.equal(latest(history, file), 'outside')
})

test('a duplicate automatic version cannot be evicted instead of the required copy', (t) => {
  const { file, history } = fixture(t)
  for (let i = 0; i < 99; i++) history.addVersion(file, String(i), { label: 'manual' })
  history.addVersion(file, 'outside', { auto: true })
  assert.equal(saveMarkdown(history, file, 'new', {}), file)
  history.addVersion(file, 'another save', { auto: true })
  assert.equal(latest(history, file), 'outside')
})

test('an actual history write error stops the save even with a known project', (t) => {
  const { file, history } = fixture(t)
  const blocked = path.join(path.dirname(file), history.directoryName, 'history')
  fs.writeFileSync(blocked, 'blocked')
  assert.deepEqual(saveMarkdown(history, file, 'new', { saveAs: true }), { backupFailed: true })
  assert.deepEqual(saveText(history, file, 'new', {}), { backupFailed: true })
  assert.equal(fs.readFileSync(file, 'utf8'), 'outside')
})

test('the draft outside the open project needs a main project for history', (t) => {
  const { file } = fixture(t, false)
  const project = path.join(path.dirname(file), 'project')
  fs.mkdirSync(project)
  const history = createProjectFile({ getProjectPath: () => project })
  assert.deepEqual(saveMarkdown(history, file, 'new', {}), { backupFailed: true })
  assert.equal(fs.readFileSync(file, 'utf8'), 'outside')
  const owned = createProjectFile({ getProjectPath: () => project, getMainPath: () => project })
  owned.initialize()
  owned.saveSettings({ options: { autoVersions: false } })
  assert.equal(saveMarkdown(owned, file, 'new', {}), file)
  assert.equal(latest(owned, file), 'outside')
})

test('without an owner all replacements return a warning and leave the original intact', async (t) => {
  const { file, history } = fixture(t, false)
  const { saveResult } = await import('../src/lib/documentSave.js')
  const warnings = []
  for (const result of [
    saveMarkdown(history, file, 'conversion', {}),
    saveMarkdown(history, file, 'article', { saveAs: true }),
    saveMarkdown(history, file, 'draft', { expectedContent: 'base' }),
    saveText(history, file, 'text', { saveAs: true }),
  ]) {
    assert.deepEqual(result, { backupFailed: true })
    assert.equal(saveResult(result, () => warnings.push('warning')), null)
  }
  assert.equal(warnings.length, 4)
  assert.equal(fs.readFileSync(file, 'utf8'), 'outside')
  assert.equal(saveMarkdown(history, path.join(path.dirname(file), 'new.md'), 'new', { returnContent: true }).content, 'new')
})

test('a failed reload cannot replace editor state and a held document needs no history', async (t) => {
  const { file, history } = fixture(t, false)
  const { saveResult } = await import('../src/lib/documentSave.js')
  const document = { filePath: file, format: 'markdown', content: 'outside' }
  let warnings = 0
  const failed = preserveReload(history, document, { expectedContent: 'old' })
  assert.equal(saveResult(failed, () => warnings++), null)
  assert.equal(warnings, 1)
  assert.equal(preserveReload(history, document, { heldElsewhere: true, expectedContent: 'old' }), document)
  const owned = createProjectFile({ getProjectPath: () => path.dirname(file) })
  assert.equal(preserveReload(owned, document, { expectedContent: 'old' }), document)
  assert.equal(latest(owned, file), 'outside')
})

test('unreadable Markdown and invalid text reach the caller as failed backups', (t) => {
  const { file, history } = fixture(t)
  const read = fs.readFileSync
  t.mock.method(fs, 'readFileSync', (target, ...args) => {
    if (target === file) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    return read(target, ...args)
  })
  assert.deepEqual(saveMarkdown(history, file, 'editor', { expectedContent: 'old' }), { backupFailed: true })
  assert.deepEqual(saveMarkdown(history, file, 'editor', { saveAs: true }), { backupFailed: true })
  assert.deepEqual(saveText(history, file, 'editor', {}), { backupFailed: true })
  t.mock.restoreAll()
  assert.equal(read(file, 'utf8'), 'outside')
  // Né UTF-8, né UTF-16, né Windows-1252: non si può conservare come testo.
  const invalid = Buffer.from([0x81, 0x80])
  fs.writeFileSync(file, invalid)
  for (const saveAs of [true, false]) {
    assert.deepEqual(saveText(history, file, 'editor', { saveAs }), { backupFailed: true })
    assert.deepEqual(saveMarkdown(history, file, 'editor', { saveAs }), { backupFailed: true })
    assert.deepEqual(read(file), invalid)
  }
})
