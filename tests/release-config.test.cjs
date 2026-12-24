const fs = require('node:fs')
const test = require('node:test')
const assert = require('node:assert/strict')

const read = (file) => fs.readFileSync(file, 'utf8')

test('Linux release builds and publishes both AppImage and DEB packages', () => {
  const packageConfig = JSON.parse(read('package.json'))
  const workflow = read('.github/workflows/build-desktop.yml')

  assert.deepEqual(packageConfig.build.linux.target, ['AppImage', 'deb'])
  assert.match(workflow, /build_args: --linux AppImage deb/)
  assert.match(workflow, /artifact_path: \|\r?\n\s+release\/\*\.AppImage\r?\n\s+release\/\*\.deb/)
  assert.match(workflow, /release-assets\/linux\/\*\.AppImage\r?\n\s+release-assets\/linux\/\*\.deb/)
})

test('release documentation names the published Linux formats', () => {
  const readme = read('README.md')
  const technicalDocs = read('docs/README.md')
  const contributing = read('CONTRIBUTING.md')

  assert.match(readme, /Linux \(AppImage, DEB\)/)
  assert.match(technicalDocs, /Linux AppImage and DEB/)
  assert.match(contributing, /Linux AppImage and DEB packages/)
})
