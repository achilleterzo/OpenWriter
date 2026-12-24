const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createSessionsStore } = require('../electron/sessions-store.cjs')

const DRAFT = 'A draft never saved to a file'
const session = (markdown) => ({ tabs: [{ id: 'a', title: 'Draft', markdown }], activeId: 'a' })

const setup = ({ content, io } = {}) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-sessions-'))
  const file = path.join(directory, 'sessions.json')
  if (content !== undefined) fs.writeFileSync(file, content)
  const problems = []
  const open = () => createSessionsStore({ file, onProblem: (problem) => problems.push(problem), ...(io ? { io } : {}) })
  return { directory, file, problems, open, store: open() }
}
const copies = (directory) => fs.readdirSync(directory).filter((name) => name.startsWith('sessions.damaged-')).map((name) => path.join(directory, name))
// A file system whose reads fail while `locked` is set, as when another program holds the file.
const lockable = () => {
  const io = { ...fs, locked: true }
  io.readFileSync = (...args) => {
    if (io.locked) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    return fs.readFileSync(...args)
  }
  return io
}

test('saves and reads back one session for each key', () => {
  const { store, open, directory, problems } = setup()
  assert.equal(store.load('one'), null)
  store.save('one', session('first'))
  store.save('two', session('second'))
  assert.deepEqual(open().load('one'), session('first'))
  assert.deepEqual(open().load('two'), session('second'))
  assert.deepEqual(copies(directory), [])
  assert.deepEqual(problems, [])
})

test('a damaged file is set aside and its text survives the following saves', () => {
  // Cut halfway, as an interrupted write would leave it.
  const damaged = JSON.stringify({ one: session(DRAFT) }).slice(0, -10)
  const { store, directory, problems } = setup({ content: damaged })
  assert.equal(store.load('one'), null)
  store.save('one', session(''))
  store.save('one', session('new work'))
  const [copy, ...others] = copies(directory)
  assert.equal(others.length, 0)
  assert.equal(fs.readFileSync(copy, 'utf8'), damaged)
  assert.ok(fs.readFileSync(copy, 'utf8').includes(DRAFT))
  assert.deepEqual(store.load('one'), session('new work'))
  assert.deepEqual(problems, [{ kind: 'damaged', copy }])
})

test('a file damaged while the application runs is set aside by the save', () => {
  const { store, file, directory } = setup()
  store.save('one', session(DRAFT))
  fs.writeFileSync(file, `{ broken ${DRAFT}`)
  store.save('one', session('new'))
  assert.equal(fs.readFileSync(copies(directory)[0], 'utf8'), `{ broken ${DRAFT}`)
  assert.deepEqual(store.load('one'), session('new'))
})

test('valid JSON that is not a set of sessions counts as damaged', () => {
  for (const content of ['null', '[]', '"text"', '']) {
    const { store, directory, problems } = setup({ content })
    assert.equal(store.load('one'), null)
    assert.equal(fs.readFileSync(copies(directory)[0], 'utf8'), content)
    assert.equal(problems.length, 1)
  }
})

test('an earlier damaged copy is never overwritten', () => {
  const { store, file, directory } = setup({ content: 'first damage' })
  store.load('one')
  fs.writeFileSync(file, 'second damage')
  store.load('one')
  assert.deepEqual(copies(directory).map((copy) => fs.readFileSync(copy, 'utf8')).sort(), ['first damage', 'second damage'])
})

test('a damaged file that cannot be moved is copied', () => {
  const io = { ...fs, renameSync: () => { throw Object.assign(new Error('held'), { code: 'EPERM' }) } }
  const { store, directory } = setup({ content: `broken ${DRAFT}`, io })
  store.load('one')
  assert.equal(fs.readFileSync(copies(directory)[0], 'utf8'), `broken ${DRAFT}`)
})

test('a damaged file that can be neither moved nor copied is left untouched', () => {
  const fail = () => { throw Object.assign(new Error('held'), { code: 'EPERM' }) }
  const { store, file, problems } = setup({ content: `broken ${DRAFT}`, io: { ...fs, renameSync: fail, copyFileSync: fail } })
  assert.equal(store.load('one'), null)
  assert.throws(() => store.save('one', session('new')))
  assert.equal(fs.readFileSync(file, 'utf8'), `broken ${DRAFT}`)
  assert.deepEqual(problems.map((problem) => problem.kind), ['unreadable'])
})

test('a file that cannot be read is not overwritten, and the person is told once', () => {
  const content = JSON.stringify({ one: session(DRAFT) })
  const { store, file, directory, problems } = setup({ content, io: lockable() })
  assert.equal(store.load('one'), null)
  assert.throws(() => store.save('one', session('new')))
  assert.equal(fs.readFileSync(file, 'utf8'), content)
  assert.deepEqual(copies(directory), [])
  assert.deepEqual(problems, [{ kind: 'unreadable', file }])
})

test('a session that could not be loaded is kept aside before being replaced', () => {
  const content = JSON.stringify({ one: session(DRAFT) })
  const io = lockable()
  const { store, directory, problems } = setup({ content, io })
  store.load('one')
  io.locked = false
  store.save('one', session(''))
  store.save('one', session('new'))
  assert.equal(copies(directory).length, 1)
  assert.equal(fs.readFileSync(copies(directory)[0], 'utf8'), content)
  assert.equal(problems.at(-1).kind, 'replaced')
})

test('the notice of a set aside file stays until it has been read', () => {
  const { store, open, directory } = setup({ content: 'broken' })
  store.load('one')
  assert.equal(open().pendingCopy(), copies(directory)[0])
  store.dismiss(copies(directory)[0])
  assert.equal(open().pendingCopy(), null)
})

test('invalid UTF-8 inside a JSON string survives a subsequent save byte for byte', () => {
  const content = Buffer.from(JSON.stringify({ one: session(DRAFT) }))
  content[content.indexOf(DRAFT)] = 0xff
  const { store, problems } = setup({ content })
  assert.equal(store.load('one'), null)
  store.save('one', session('new'))
  assert.equal(problems[0].kind, 'damaged')
  assert.deepEqual(fs.readFileSync(problems[0].copy), content)
  assert.deepEqual(store.load('one'), session('new'))
})

test('malformed sessions are preserved and reported before restoring any project', () => {
  for (const invalid of [
    null, [], {}, { tabs: { markdown: DRAFT } }, { tabs: [null] },
    { tabs: [{ markdown: {} }] }, { tabs: [{ id: 'a', markdown: 42 }] },
    { tabs: [], texts: [null] }, { tabs: [], browser: [null] },
    { tabs: [], expanded: {} }, { tabs: [], chatContext: { pinnedIds: {} } },
  ]) {
    const content = JSON.stringify({ one: session(DRAFT), two: invalid })
    const { store, problems } = setup({ content })
    assert.equal(store.load('one'), null)
    store.save('one', session('new'))
    assert.equal(problems[0].kind, 'damaged')
    assert.equal(fs.readFileSync(problems[0].copy, 'utf8'), content)
    assert.deepEqual(store.load('one'), session('new'))
  }
})

test('only an existing recovery file in the sessions directory can be revealed', () => {
  const { store, file, directory } = setup({ content: 'broken' })
  store.load('one')
  const copy = store.pendingCopy()
  const name = path.basename(copy)
  const unrelated = path.join(directory, 'private.json')
  fs.writeFileSync(unrelated, 'private')
  for (const target of [
    unrelated, path.join(directory, '..', name), name, copy + '.exe',
    path.join(directory, 'sessions.damaged-anything.json'),
    directory + path.sep + '..' + path.sep + path.basename(directory) + path.sep + name,
  ]) {
    fs.writeFileSync(file + '.notice', target)
    assert.equal(store.pendingCopy(), null)
  }
  fs.writeFileSync(file + '.notice', copy)
  fs.unlinkSync(copy)
  assert.equal(store.pendingCopy(), null)
  fs.mkdirSync(copy)
  assert.equal(store.pendingCopy(), null)
})
