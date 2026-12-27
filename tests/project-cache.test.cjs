const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createProjectCache } = require('../electron/project-cache.cjs')
const { createProjectsStore } = require('../electron/projects.cjs')

const PNG = Buffer.from('89504e470d0a1a0a0001', 'hex')

function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-cache-'))
  const project = path.join(root, 'progetto')
  fs.mkdirSync(path.join(project, '.ow'), { recursive: true })
  fs.writeFileSync(path.join(project, '.ow', 'project.json'), JSON.stringify({ name: 'Romanzo', options: { sharedKnowledge: false } }))
  fs.writeFileSync(path.join(project, '.ow', 'icon.png'), PNG)
  const data = path.join(root, 'dati')
  const open = (options = {}) => createProjectCache({ directory: () => data, ...options })
  return { root, project, open, remove: () => fs.rmSync(root, { recursive: true, force: true }) }
}

test('dopo la prima lettura nome e icona vengono dalla cache, anche se il disco non c\'è più', async () => {
  const w = workspace()
  try {
    let resized = 0
    const first = w.open({ resize: (buffer) => { resized += 1; return buffer } })
    // Senza aspettare non si legge nulla nel thread principale: la risposta è «sconosciuto».
    assert.equal(first.entry(w.project).name, '')
    const { iconHash, ...entry } = await first.ready(w.project)
    assert.deepEqual(entry, { name: 'Romanzo', searchIndex: true, shared: false, web: false, missing: false, icon: 'png' })
    fs.rmSync(w.project, { recursive: true, force: true })
    const later = w.open({ run: () => assert.fail('il disco del progetto non si deve leggere') })
    const store = createProjectsStore({ filePath: () => path.join(w.root, 'projects.json'), describe: (directory) => later.entry(directory) })
    store.touch(w.project)
    assert.deepEqual(store.list().map(({ name, missing }) => ({ name, missing })), [{ name: 'Romanzo', missing: false }])
    assert.equal(await later.icon(w.project), `data:image/png;base64,${PNG.toString('base64')}`)
    assert.equal(resized, 1)
  } finally { w.remove() }
})

test('rileggendo si vedono i cambiamenti; una cartella assente conserva nome, icona e sotto-progetti', async () => {
  const w = workspace()
  try {
    let changes = 0
    const cache = w.open({ onChange: () => { changes += 1 } })
    await cache.ready(w.project)
    fs.mkdirSync(path.join(w.project, 'sotto', '.ow'), { recursive: true })
    assert.deepEqual(await cache.scanOwners(w.project), [path.join(w.project, 'sotto')])
    await cache.refresh(w.project)
    assert.equal(changes, 1)
    fs.writeFileSync(path.join(w.project, '.ow', 'project.json'), JSON.stringify({ name: 'Saggio' }))
    assert.equal(cache.entry(w.project).name, 'Romanzo')
    await cache.refresh(w.project)
    assert.equal(cache.entry(w.project).name, 'Saggio')
    assert.equal(cache.entry(w.project).shared, true)
    fs.rmSync(w.project, { recursive: true, force: true })
    await cache.refresh(w.project)
    const gone = cache.entry(w.project)
    assert.equal(gone.missing, true)
    assert.equal(gone.name, 'Saggio')
    assert.ok(await cache.icon(w.project))
    assert.deepEqual(await cache.scanOwners(w.project), [path.join(w.project, 'sotto')])
    cache.forget(w.project)
    assert.equal(w.open().owners(w.project), null)
  } finally { w.remove() }
})

test('look legge adesso condivisione e segni, e le decisioni superate si riconoscono nel thread', async () => {
  const w = workspace()
  try {
    const cache = w.open()
    await cache.ready(w.project)
    fs.mkdirSync(path.join(w.project, 'adr'), { recursive: true })
    fs.writeFileSync(path.join(w.project, 'adr', '1.md'), '---\nstatus: superseded\n---\n# Decisione\n')
    fs.writeFileSync(path.join(w.project, '.ow', 'folders.json'), JSON.stringify([{ path: 'adr', marks: ['adr'] }]))
    fs.writeFileSync(path.join(w.project, '.ow', 'project.json'), JSON.stringify({ name: 'Romanzo' }))
    const [first, second] = [cache.look(w.project), cache.look(w.project)]
    assert.equal(first, second)
    const seen = await first
    assert.equal(seen.shared, true)
    assert.deepEqual(seen.marks, [{ path: 'adr', marks: ['adr'], missing: false }])
    assert.equal(cache.entry(w.project).shared, true)
    const found = await cache.outdated(w.project, [{ id: 0, relative: 'adr/1.md', folders: ['adr'] }])
    assert.deepEqual(found.map((item) => [item.id, item.outdated.state]), [[0, 'superseded']])
    fs.rmSync(w.project, { recursive: true, force: true })
    assert.equal((await cache.look(w.project)).shared, false)
    assert.equal(cache.entry(w.project).missing, true)
    assert.equal(cache.entry(w.project).name, 'Romanzo')
  } finally { w.remove() }
})
