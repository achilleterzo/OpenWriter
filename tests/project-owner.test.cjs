const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { findOwners } = require('../electron/project-owner.cjs')

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-owners-'))
  for (const directory of ['.ow', 'a/.ow', 'a/b/c/.ow', 'node_modules/x/.ow', '.hidden/.ow', 'plain/deeper']) fs.mkdirSync(path.join(root, directory), { recursive: true })
  return root
}

test('findOwners finds every folder with its own .ow, and nothing in a missing folder', () => {
  const root = tree()
  try {
    assert.deepEqual(findOwners(root).sort(), [path.join(root, 'a'), path.join(root, 'a', 'b', 'c')])
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
  assert.deepEqual(findOwners(path.join(os.tmpdir(), 'ow-missing-folder-for-test')), [])
})
