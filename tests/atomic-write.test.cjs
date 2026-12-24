const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { writeFileAtomic } = require('../electron/atomic-write.cjs')

function temporaryDirectory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'openwriter-atomic-'))
}

test('fsync del temporaneo avviene prima della rinomina', () => {
  const directory = temporaryDirectory()
  const target = path.join(directory, 'document.json')
  const events = []
  const originalFsync = fs.fsyncSync
  const originalRename = fs.renameSync

  fs.fsyncSync = (descriptor) => {
    events.push(['fsync', descriptor])
    return originalFsync(descriptor)
  }
  fs.renameSync = (from, to) => {
    events.push(['rename', from, to])
    return originalRename(from, to)
  }

  try {
    writeFileAtomic(target, 'salvato')
  } finally {
    fs.fsyncSync = originalFsync
    fs.renameSync = originalRename
    fs.rmSync(directory, { recursive: true, force: true })
  }

  assert.equal(events.filter(([kind]) => kind === 'fsync').length, 1)
  assert.equal(events[0][0], 'fsync')
  assert.equal(events[1][0], 'rename')
  assert.notEqual(path.basename(events[1][1]), 'document.json.tmp')
})

test('un vecchio file .tmp della persona non viene sovrascritto', () => {
  const directory = temporaryDirectory()
  const target = path.join(directory, 'document.json')
  const oldTemporary = `${target}.tmp`
  fs.writeFileSync(oldTemporary, 'file della persona')

  try {
    writeFileAtomic(target, 'nuovo contenuto')
    assert.equal(fs.readFileSync(target, 'utf8'), 'nuovo contenuto')
    assert.equal(fs.readFileSync(oldTemporary, 'utf8'), 'file della persona')
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('a name collision leaves the existing file intact and uses a new name', (t) => {
  const directory = temporaryDirectory()
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const target = path.join(directory, 'document.json')
  const open = fs.openSync
  let existing
  t.mock.method(fs, 'openSync', (file, flags, mode) => {
    if (!existing) {
      existing = file
      fs.writeFileSync(existing, 'original')
    }
    return open(file, flags, mode)
  })

  writeFileAtomic(target, 'saved')
  assert.notEqual(existing, target)
  assert.equal(fs.readFileSync(existing, 'utf8'), 'original')
  assert.equal(fs.readFileSync(target, 'utf8'), 'saved')
})

test('se la rinomina resta bloccata non scrive direttamente sulla destinazione', () => {
  const directory = temporaryDirectory()
  const target = path.join(directory, 'document.json')
  fs.writeFileSync(target, 'versione precedente')
  const originalRename = fs.renameSync
  const originalWait = Atomics.wait
  let attempts = 0
  fs.renameSync = () => {
    attempts += 1
    const error = new Error('file occupato')
    error.code = 'EPERM'
    throw error
  }
  Atomics.wait = () => 'ok'

  try {
    let recoveryPath
    assert.throws(() => writeFileAtomic(target, 'versione nuova'), (error) => {
      assert.match(error.message, /file occupato/)
      assert.equal(error.code, 'EPERM')
      recoveryPath = error.path
      assert.ok(error.message.includes(recoveryPath))
      return true
    })
    assert.equal(attempts, 6)
    assert.equal(fs.readFileSync(target, 'utf8'), 'versione precedente')
    const leftovers = fs.readdirSync(directory).filter((name) => name !== 'document.json')
    assert.equal(leftovers.length, 1)
    assert.equal(recoveryPath, path.join(directory, leftovers[0]))
    assert.equal(fs.readFileSync(path.join(directory, leftovers[0]), 'utf8'), 'versione nuova')
  } finally {
    fs.renameSync = originalRename
    Atomics.wait = originalWait
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('un file in sola lettura si può salvare con i suoi permessi', () => {
  const directory = temporaryDirectory()
  const target = path.join(directory, 'document.json')

  try {
    writeFileAtomic(target, 'primo', { mode: 0o444 })
    assert.equal(fs.readFileSync(target, 'utf8'), 'primo')
    // Windows refuses to rename over a read-only file, so replacing one is checked elsewhere only.
    if (process.platform !== 'win32') {
      writeFileAtomic(target, 'secondo', { mode: 0o444 })
      assert.equal(fs.readFileSync(target, 'utf8'), 'secondo')
      assert.equal(fs.statSync(target).mode & 0o777, 0o444)
    }
    assert.deepEqual(fs.readdirSync(directory), ['document.json'])
  } finally {
    for (const name of fs.readdirSync(directory)) fs.chmodSync(path.join(directory, name), 0o644)
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('un nome lungo quasi quanto il file system consente si può salvare', () => {
  const directory = temporaryDirectory()
  // 250 bytes of ASCII, then 243 bytes of accented letters: both close to the usual limit of 255.
  const names = [`${'a'.repeat(247)}.md`, `${'è'.repeat(120)}.md`]

  try {
    for (const name of names) {
      writeFileAtomic(path.join(directory, name), 'contenuto')
      assert.equal(fs.readFileSync(path.join(directory, name), 'utf8'), 'contenuto')
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

const failures = [
  // A full disk leaves part of the content behind.
  ['la scrittura del temporaneo', 'writeFileSync', (original, [descriptor]) => original(descriptor, 'parz')],
  ['il flush del temporaneo', 'fsyncSync', () => {}],
  ['la rinomina con un errore non transitorio', 'renameSync', () => {}],
]

for (const [step, method, partialEffect] of failures) {
  test(`se fallisce ${step} il temporaneo viene rimosso`, () => {
    const directory = temporaryDirectory()
    const target = path.join(directory, 'document.json')
    fs.writeFileSync(target, 'versione precedente')
    const original = fs[method]
    fs[method] = (...args) => {
      partialEffect(original, args)
      throw Object.assign(new Error('disco pieno'), { code: 'ENOSPC' })
    }

    try {
      try {
        assert.throws(() => writeFileAtomic(target, 'versione nuova'), /disco pieno/)
      } finally {
        fs[method] = original
      }
      assert.equal(fs.readFileSync(target, 'utf8'), 'versione precedente')
      assert.deepEqual(fs.readdirSync(directory), ['document.json'])
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })
}
