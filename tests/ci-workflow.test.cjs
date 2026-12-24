const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')

const workflow = fs.readFileSync('.github/workflows/ci.yml', 'utf8')
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const packageLock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'))

test('la CI controlla richieste di modifica e il ramo principale', () => {
  assert.match(workflow, /\bpull_request:\s*\r?\n/)
  assert.match(workflow, /\bpush:\s*\r?\n\s+branches:\s*\r?\n\s+- main\b/)
})

test('la CI esegue lint e test prima della pubblicazione', () => {
  assert.match(workflow, /run:\s*npm run lint\b/)
  assert.match(workflow, /run:\s*npm test\b/)
})

test('le dipendenze dirette hanno versioni riproducibili', () => {
  const directDependencies = {
    ...packageJson.dependencies,
    ...packageJson.devDependencies,
  }

  for (const [name, requested] of Object.entries(directDependencies)) {
    assert.notEqual(requested, 'latest', `${name} non deve usare latest`)
  }

  const fixedDependencies = [
    '@vitejs/plugin-react',
    'autoprefixer',
    'concurrently',
    'electron',
    'postcss',
    'react',
    'react-dom',
    'vite',
    'wait-on',
  ]

  for (const name of fixedDependencies) {
    const requested = packageJson.devDependencies[name]
    const locked = packageLock.packages[`node_modules/${name}`]?.version
    assert.ok(locked, `${name} deve avere una versione nel lockfile`)
    assert.equal(requested, locked, `${name} deve essere fissata alla versione del lockfile`)
  }
})
