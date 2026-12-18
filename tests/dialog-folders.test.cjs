const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { createDialogFolders } = require('../electron/dialog-folders.cjs')

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-dialog-'))
  const folder = path.join(root, 'cartella')
  fs.mkdirSync(folder)
  fs.writeFileSync(path.join(folder, 'file.txt'), 'x')
  return { root, folder, file: path.join(root, 'state', 'dialog-folders.json') }
}

test('dialog-folders: senza nulla di ricordato vale il predefinito', () => {
  const { file } = setup()
  assert.equal(createDialogFolders({ file }).folderFor('C:\\progetto', 'predefinito'), 'predefinito')
})

test('dialog-folders: ricorda la cartella del file scelto, per progetto, e sopravvive al riavvio', () => {
  const { folder, file, root } = setup()
  const first = createDialogFolders({ file })
  first.remember(path.join(root, 'A'), path.join(folder, 'file.txt'))
  assert.equal(first.folderFor(path.join(root, 'A'), 'x'), folder)
  assert.equal(first.folderFor(path.join(root, 'B'), 'x'), 'x')
  assert.equal(createDialogFolders({ file }).folderFor(path.join(root, 'A'), 'x'), folder)
})

test('dialog-folders: ogni genere di scelta ricorda la sua cartella', () => {
  const { folder, file, root } = setup()
  const store = createDialogFolders({ file })
  store.remember('P', path.join(folder, 'file.txt'), 'image')
  assert.equal(store.folderFor('P', 'x', 'image'), folder)
  assert.equal(store.folderFor('P', 'x', 'attachment'), 'x')
  assert.equal(store.folderFor('P', 'x'), 'x')
  assert.ok(root)
})

test('dialog-folders: scegliendo una cartella si ricorda la sua madre', () => {
  const { folder, file, root } = setup()
  const store = createDialogFolders({ file })
  store.remember('', folder)
  assert.equal(store.folderFor('', 'x'), root)
})

test('dialog-folders: una cartella sparita torna al predefinito', () => {
  const { folder, file } = setup()
  const store = createDialogFolders({ file })
  store.remember('P', path.join(folder, 'file.txt'))
  fs.rmSync(folder, { recursive: true })
  assert.equal(store.folderFor('P', 'x'), 'x')
})

test('dialog-folders: percorsi relativi o vuoti si ignorano', () => {
  const { file } = setup()
  const store = createDialogFolders({ file })
  store.remember('P', 'relativo/file.txt')
  store.remember('P', '')
  assert.equal(store.folderFor('P', 'x'), 'x')
})
