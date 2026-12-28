// Contratto IPC: i nomi dei canali e delle funzioni di `electronAPI` devono combaciare tra il preload, il processo principale e l'interfaccia.
// Un nome sbagliato non dà errori di sintassi né di lint: si scopre a runtime, quando la chiamata non arriva. Qui si legge il codice (nessuna app avviata).
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

const root = path.join(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const walk = (directory, extensions) => fs.readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap((entry) => {
  const relative = `${directory}/${entry.name}`
  if (entry.isDirectory()) return walk(relative, extensions)
  return extensions.some((extension) => entry.name.endsWith(extension)) ? [relative] : []
})

const electronFiles = fs.readdirSync(path.join(root, 'electron')).filter((name) => name.endsWith('.cjs') && name !== 'preload.cjs').map((name) => `electron/${name}`)
const electronSource = electronFiles.map(read).join('\n')
const preloadSource = read('electron/preload.cjs')

test('save handlers forward backup failures before reporting success or updating an editor', () => {
  const main = read('electron/main.cjs')
  const app = read('src/App.jsx')
  const browser = read('src/components/BrowserPane.jsx')
  assert.match(main, /const result = saveMarkdown\(projectFile,[^\n]+\n\s*if \(!result\.conflict && !result\.backupFailed\)[^\n]+document:saved[^\n]+\n\s*return result/)
  assert.match(main, /return saveText\(projectFile, target, text,/)
  assert.match(main, /return preserveReload\(projectFile, document, options\)/)
  assert.match(app, /saveResult\(await electronAPI\.reopenDocument\(candidate\.filePath,[\s\S]*?heldElsewhere: candidate\.heldElsewhere,[\s\S]*?reportBackupFailure\)[\s\S]*?if \(document\?\.format !== 'markdown'\) continue/)
  assert.match(app, /saveResult\(await electronAPI\.saveMarkdown\([\s\S]*?reportBackupFailure\)/)
  assert.match(app, /saveResult\(await electronAPI\.saveTextFile\([^\n]+reportBackupFailure\)/)
  assert.match(app, /saveMarkdown\([^\n]+tab\.convertTo[\s\S]*?const saved = saveResult\(result, reportBackupFailure\)\s+if \(saved\)/)
  assert.match(app, /<BrowserPane [^>]+onBackupFailure=\{reportBackupFailure\}/)
  assert.match(browser, /saveResult\(await window\.electronAPI\.saveMarkdown\([\s\S]*?onBackupFailure\)\s+if \(saved\)/)
  assert.match(app, /notify\('warning', t\('Could not preserve the outside version; the file was not changed'\)\)/)
})

// Canali scritti come testo fisso: `ipcRenderer.invoke('a:b'`. Quelli costruiti a runtime non si possono leggere e non contano.
const literals = (source, call) => new Set([...source.matchAll(new RegExp(`${call}\\(\\s*'([^']+)'`, 'g'))].map((match) => match[1]))
const sorted = (set) => [...set].sort()

// Canali che il processo principale gestisce ma che il preload non chiama: chi li usa è un'altra pagina (ad esempio l'anteprima incorporata).
const HANDLED_WITHOUT_PRELOAD = new Set(['embed:reply'])

test('IPC: ogni invoke del preload ha un gestore nel processo principale', () => {
  const invoked = literals(preloadSource, 'ipcRenderer\\.invoke')
  const handled = literals(electronSource, 'ipcMain\\.handle')
  assert.ok(invoked.size > 200, `letti solo ${invoked.size} invoke: il controllo non legge più il preload`)
  assert.ok(handled.size > 200, `letti solo ${handled.size} gestori: il controllo non legge più il processo principale`)
  assert.deepEqual(sorted(invoked).filter((name) => !handled.has(name)), [], 'chiamate senza gestore: a runtime falliscono con "No handler registered"')
})

test('IPC: ogni gestore del processo principale è chiamato dal preload (o è nell\'elenco delle eccezioni)', () => {
  const invoked = literals(preloadSource, 'ipcRenderer\\.invoke')
  const handled = literals(electronSource, 'ipcMain\\.handle')
  assert.deepEqual(sorted(handled).filter((name) => !invoked.has(name) && !HANDLED_WITHOUT_PRELOAD.has(name)), [], 'gestori che nessuno chiama: codice morto o un nome cambiato da una parte sola')
})

test('IPC: ogni send/sendSync del preload ha un ipcMain.on', () => {
  const sent = new Set([...literals(preloadSource, 'ipcRenderer\\.send'), ...literals(preloadSource, 'ipcRenderer\\.sendSync')])
  const listened = literals(electronSource, 'ipcMain\\.on')
  assert.ok(sent.size > 5)
  assert.deepEqual(sorted(sent).filter((name) => !listened.has(name)), [], 'messaggi inviati che nessuno riceve')
})

test('IPC: ogni evento ascoltato dal preload è inviato dal processo principale', () => {
  const listening = literals(preloadSource, 'ipcRenderer\\.on')
  assert.ok(listening.size > 15)
  // L'invio può essere `webContents.send('a:b'…)` oppure passare da una funzione che riceve il nome: basta che il nome compaia tra apici fuori dal preload.
  const missing = sorted(listening).filter((name) => !electronSource.includes(`'${name}'`) && !electronSource.includes(`\`${name}\``))
  assert.deepEqual(missing, [], 'eventi ascoltati che il processo principale non invia mai')
})

// La forma di `electronAPI`: si carica il preload con un `electron` finto che cattura l'oggetto esposto.
function exposedApi() {
  let exposed = null
  const fakeElectron = {
    contextBridge: { exposeInMainWorld: (name, api) => { if (name === 'electronAPI') exposed = api } },
    ipcRenderer: { sendSync: () => ({}), send() {}, on() {}, removeListener() {}, invoke: async () => null },
    webUtils: { getPathForFile: () => '' },
  }
  const originalLoad = Module._load
  Module._load = function patched(request, ...rest) { return request === 'electron' ? fakeElectron : originalLoad.call(this, request, ...rest) }
  try {
    const file = path.join(root, 'electron', 'preload.cjs')
    delete require.cache[file]
    require(file)
  } finally {
    Module._load = originalLoad
  }
  return exposed
}

test('IPC: ogni electronAPI.x usato dall\'interfaccia esiste nel preload', () => {
  const api = exposedApi()
  assert.ok(api && Object.keys(api).length > 150, 'il preload non espone più electronAPI come prima')
  const missing = []
  let uses = 0
  for (const file of walk('src', ['.js', '.jsx'])) {
    const source = read(file)
    for (const match of source.matchAll(/\belectronAPI\??\.([A-Za-z_]\w*)(?:\??\.([A-Za-z_]\w*))?/g)) {
      uses += 1
      const [, name, member] = match
      if (!(name in api)) { missing.push(`${file}: electronAPI.${name}`); continue }
      const value = api[name]
      // Un gruppo (oggetto con funzioni): il secondo nome deve esistere. Una funzione o un valore: il resto è una proprietà o una chiamata, non un nome dell'API.
      if (member && value && typeof value === 'object' && !(member in value)) missing.push(`${file}: electronAPI.${name}.${member}`)
    }
  }
  assert.ok(uses > 300, `letti solo ${uses} usi di electronAPI: il controllo non legge più src/`)
  assert.deepEqual([...new Set(missing)].sort(), [], 'funzioni usate dall\'interfaccia che il preload non espone')
})

test('uno spostamento si annuncia a tutte le finestre, e rileggere un file che non c\'è più non è un errore', () => {
  const read = (file) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', file), 'utf8')
  const main = read('electron/main.cjs')
  assert.match(main, /events\.broadcast\('workspace:path-moved', \{ from, to \}\)/)
  assert.match(main, /function moveArtifacts\(source, destination\) \{\r?\n\s+announceMoved\(source, destination\)/)
  assert.match(main, /if \(options && error\.code === 'ENOENT'\) return null/)
  assert.match(read('electron/preload.cjs'), /ipcRenderer\.on\('workspace:path-moved'/)
  assert.match(read('src/App.jsx'), /onPathMoved\?\.\(/)
})

test('il controllo AI dice quale documento verificare, lo allega e registra il punteggio solo lì', () => {
  const read = (file) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', file), 'utf8')
  assert.match(read('src/App.jsx'), /aiCheckRequest\('', tab \? \{ id, title: tab\.title, path: tab\.filePath \|\| tab\.sourcePath \}/)
  assert.match(read('src/lib/aiCheck.js'), /documentId: id/)
  const chat = read('src/components/AiChatPanel.jsx')
  assert.match(chat, /const onceId = documentId \|\| attachedId/)
  assert.match(chat, /aiCheckTarget: documentId/)
  assert.match(read('src/lib/aiTools.js'), /context\.aiCheckTarget && tab\.id !== context\.aiCheckTarget/)
})
