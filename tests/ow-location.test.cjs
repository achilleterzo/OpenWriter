const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const location = require('../electron/ow-location.cjs')
const { createProjectFile } = require('../electron/project-file.cjs')

const temporary = (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-location-'))
  t.after(() => {
    delete process.env.OPENWRITER_OW_HOME
    fs.rmSync(directory, { recursive: true, force: true })
  })
  const project = path.join(directory, 'project')
  fs.mkdirSync(project)
  location.configure(path.join(directory, 'data'))
  return { directory, project, file: createProjectFile({ getProjectPath: () => project }) }
}

test('a new .ow gets a .gitignore for personal data, and an edited one is kept', (t) => {
  const { project, file } = temporary(t)
  file.initialize()
  const ignore = path.join(project, '.ow', '.gitignore')
  const lines = fs.readFileSync(ignore, 'utf8').split('\n')
  for (const entry of ['chat/', 'history/', 'browser-history.json', 'links.json']) assert.ok(lines.includes(entry), entry)
  assert.ok(!lines.includes('context.md') && !lines.includes('project.json'))
  fs.writeFileSync(ignore, '*\n')
  file.initialize()
  assert.equal(fs.readFileSync(ignore, 'utf8'), '*\n')
})

test('the data moves out of the project and back without losing anything', (t) => {
  const { project, file } = temporary(t)
  file.initialize()
  fs.writeFileSync(path.join(project, '.ow', 'context.md'), 'rules')
  assert.equal(location.setExternal(project, true), true)
  assert.ok(!fs.existsSync(path.join(project, '.ow')))
  assert.ok(location.hasOw(project))
  assert.equal(file.getSettings().ai.context, 'rules')
  file.initialize()
  assert.ok(!fs.existsSync(path.join(project, '.ow')))
  const outside = location.owDir(project)
  assert.equal(location.setExternal(project, false), true)
  assert.equal(fs.readFileSync(path.join(project, '.ow', 'context.md'), 'utf8'), 'rules')
  assert.ok(!fs.existsSync(outside))
})

test('a .ow that appeared in the project is not overwritten', (t) => {
  const { project, file } = temporary(t)
  file.initialize()
  location.setExternal(project, true)
  fs.mkdirSync(path.join(project, '.ow'))
  fs.writeFileSync(path.join(project, '.ow', 'context.md'), 'other')
  assert.throws(() => location.setExternal(project, false), { code: 'OW_EXISTS' })
  assert.ok(location.isExternal(project))
})

test('renaming a parent folder keeps the external data', (t) => {
  const { directory, project, file } = temporary(t)
  file.initialize()
  location.setExternal(project, true)
  const data = location.owDir(project)
  const moved = path.join(directory, 'renamed')
  fs.renameSync(project, moved)
  location.relocate(project, moved)
  assert.equal(location.owDir(moved), data)
  assert.ok(!location.isExternal(project))
})
