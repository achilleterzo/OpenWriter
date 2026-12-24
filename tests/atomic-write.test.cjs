const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { writeFileAtomic } = require('../electron/atomic-write.cjs')

function temporaryDirectory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'openwriter-atomic-'))
}

test('OpenWriter writes and flushes the complete temporary file before renaming it', (t) => {
  const directory = temporaryDirectory()
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const target = path.join(directory, 'document.json')
  const content = 'First line\nSecond line\n'
  const events = []
  const { openSync, writeFileSync, fsyncSync, renameSync } = fs
  let temporary
  let descriptor

  t.mock.method(fs, 'openSync', (file, flags, mode) => {
    const fd = openSync(file, flags, mode)
    if (flags === 'wx') {
      temporary = file
      descriptor = fd
      events.push(['create', file, fd])
    }
    return fd
  })
  t.mock.method(fs, 'writeFileSync', (fd, data) => {
    writeFileSync(fd, data)
    events.push(['write', fd, data])
  })
  t.mock.method(fs, 'fsyncSync', (fd) => {
    events.push(['flush', fd, fs.readFileSync(temporary, 'utf8')])
    return fsyncSync(fd)
  })
  t.mock.method(fs, 'renameSync', (from, to) => {
    events.push(['rename', from, to])
    return renameSync(from, to)
  })

  writeFileAtomic(target, content)
  assert.equal(path.dirname(temporary), directory)
  assert.notEqual(temporary, target)
  assert.notEqual(temporary, target + '.tmp')
  assert.deepEqual(events, [
    ['create', temporary, descriptor],
    ['write', descriptor, content],
    ['flush', descriptor, content],
    ['rename', temporary, target],
  ])
})

test('saving preserves an existing .tmp file belonging to the user', () => {
  const directory = temporaryDirectory()
  const target = path.join(directory, 'document.json')
  const oldTemporary = `${target}.tmp`
  fs.writeFileSync(oldTemporary, 'user data')

  try {
    writeFileAtomic(target, 'new content')
    assert.equal(fs.readFileSync(target, 'utf8'), 'new content')
    assert.equal(fs.readFileSync(oldTemporary, 'utf8'), 'user data')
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

test('a persistently blocked rename preserves the destination and reports the recovery path', () => {
  const directory = temporaryDirectory()
  const target = path.join(directory, 'document.json')
  fs.writeFileSync(target, 'previous version')
  const originalRename = fs.renameSync
  const originalWait = Atomics.wait
  let attempts = 0
  fs.renameSync = () => {
    attempts += 1
    const error = new Error('file is busy')
    error.code = 'EPERM'
    throw error
  }
  Atomics.wait = () => 'ok'

  try {
    let recoveryPath
    assert.throws(() => writeFileAtomic(target, 'new version'), (error) => {
      assert.match(error.message, /file is busy/)
      assert.equal(error.code, 'EPERM')
      recoveryPath = error.path
      assert.ok(error.message.includes(recoveryPath))
      return true
    })
    assert.equal(attempts, 6)
    assert.equal(fs.readFileSync(target, 'utf8'), 'previous version')
    const leftovers = fs.readdirSync(directory).filter((name) => name !== 'document.json')
    assert.equal(leftovers.length, 1)
    assert.equal(recoveryPath, path.join(directory, leftovers[0]))
    assert.equal(fs.readFileSync(path.join(directory, leftovers[0]), 'utf8'), 'new version')
  } finally {
    fs.renameSync = originalRename
    Atomics.wait = originalWait
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('saving a file with read-only permissions preserves the requested mode', () => {
  const directory = temporaryDirectory()
  const target = path.join(directory, 'document.json')

  try {
    writeFileAtomic(target, 'first', { mode: 0o444 })
    assert.equal(fs.readFileSync(target, 'utf8'), 'first')
    // Windows refuses to rename over a read-only file, so replacing one is checked elsewhere only.
    if (process.platform !== 'win32') {
      writeFileAtomic(target, 'second', { mode: 0o444 })
      assert.equal(fs.readFileSync(target, 'utf8'), 'second')
      assert.equal(fs.statSync(target).mode & 0o777, 0o444)
    }
    assert.deepEqual(fs.readdirSync(directory), ['document.json'])
  } finally {
    for (const name of fs.readdirSync(directory)) fs.chmodSync(path.join(directory, name), 0o644)
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('saving supports file names near the file system length limit', () => {
  const directory = temporaryDirectory()
  // 250 bytes of ASCII, then 243 bytes of accented letters: both close to the usual limit of 255.
  const names = [`${'a'.repeat(247)}.md`, `${'è'.repeat(120)}.md`]

  try {
    for (const name of names) {
      writeFileAtomic(path.join(directory, name), 'content')
      assert.equal(fs.readFileSync(path.join(directory, name), 'utf8'), 'content')
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

const failures = [
  // A full disk leaves part of the content behind.
  ['writing the temporary file', 'writeFileSync', (original, [descriptor]) => original(descriptor, 'part')],
  ['flushing the temporary file', 'fsyncSync', () => {}],
  ['a non-retryable rename operation', 'renameSync', () => {}],
]

for (const [step, method, partialEffect] of failures) {
  test(`the temporary file is removed if ${step} fails`, () => {
    const directory = temporaryDirectory()
    const target = path.join(directory, 'document.json')
    fs.writeFileSync(target, 'previous version')
    const original = fs[method]
    fs[method] = (...args) => {
      partialEffect(original, args)
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
    }

    try {
      try {
        assert.throws(() => writeFileAtomic(target, 'new version'), /disk full/)
      } finally {
        fs[method] = original
      }
      assert.equal(fs.readFileSync(target, 'utf8'), 'previous version')
      assert.deepEqual(fs.readdirSync(directory), ['document.json'])
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })
}
