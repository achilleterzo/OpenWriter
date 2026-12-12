const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { findOwners, findOwnersAsync } = require('../electron/project-owner.cjs')

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-owners-'))
  for (const directory of ['.ow', 'a/.ow', 'a/b/c/.ow', 'node_modules/x/.ow', '.hidden/.ow', 'plain/deeper']) fs.mkdirSync(path.join(root, directory), { recursive: true })
  return root
}

test('findOwnersAsync finds the same sub-projects as findOwners', async () => {
  const root = tree()
  try {
    const expected = [path.join(root, 'a'), path.join(root, 'a', 'b', 'c')]
    assert.deepEqual(findOwners(root).sort(), expected)
    assert.deepEqual((await findOwnersAsync(root)).sort(), expected)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('findOwnersAsync of a missing folder is empty', async () => {
  assert.deepEqual(await findOwnersAsync(path.join(os.tmpdir(), 'ow-missing-folder-for-test')), [])
})
