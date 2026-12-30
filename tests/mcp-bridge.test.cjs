const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { createMcpBridge } = require('../electron/mcp-bridge.cjs')

/** Il collegamento con l'editor (file pubblicato, diagnosi), la ricerca nei riferimenti e le chiamate in serie e in parallelo, sul server MCP vero. */
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-mcp-bridge-'))
  const project = path.join(root, 'P')
  const sources = path.join(root, 'assets')
  const data = path.join(root, 'data')
  for (const folder of [path.join(project, '.ow'), path.join(sources, 'net'), data]) fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(project, 'nota.md'), '# Nota\n')
  fs.writeFileSync(path.join(sources, 'net', 'Link.cs'), 'public class ClientLink {}\n')
  fs.writeFileSync(path.join(root, 'fuori.cs'), 'public class ClientLink {}\n')
  fs.writeFileSync(path.join(project, '.ow', 'references.json'), JSON.stringify([{ name: 'assets', path: sources, addedAt: new Date().toISOString() }]))
  fs.writeFileSync(path.join(data, 'projects.json'), JSON.stringify([{ path: project, openedAt: new Date().toISOString() }]))
  return { root, project, sources, data, file: path.join(data, 'mcp-bridge.json') }
}

function startServer({ project, data }, extra = []) {
  const child = spawn(process.execPath, [path.join(__dirname, '../electron/mcp-server.cjs'), '--project', project, '--data', data, ...extra], { stdio: ['pipe', 'pipe', 'pipe'] })
  const waiting = new Map()
  let buffer = ''
  let errors = ''
  child.stderr.on('data', (chunk) => { errors += chunk })
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let at
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, at)
      buffer = buffer.slice(at + 1)
      if (line.trim()) { const message = JSON.parse(line); waiting.get(message.id)?.(message) }
    }
  })
  let id = 0
  const send = (method, params) => new Promise((resolve) => { const mine = ++id; waiting.set(mine, resolve); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: mine, method, params })}\n`) })
  return {
    ready: send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }),
    async call(name, args = {}) {
      const answer = await send('tools/call', { name, arguments: args })
      return { text: answer.result?.content?.[0]?.text ?? answer.error?.message ?? '', error: Boolean(answer.result?.isError || answer.error) }
    },
    errors: () => errors,
    stop: () => child.kill(),
  }
}

async function withServer(work, extra) {
  const env = setup()
  const server = startServer(env, extra)
  try { await server.ready; await work(env, server) } finally { server.stop(); fs.rmSync(env.root, { recursive: true, force: true }) }
}

const fakeWindow = () => ({ isDestroyed: () => false, webContents: { send: () => {}, executeJavaScript: async () => true } })
const until = async (check) => { for (let attempt = 0; attempt < 100; attempt += 1) { if (check()) return; await new Promise((resolve) => setTimeout(resolve, 20)) } assert.fail('timeout') }
const readPid = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).pid } catch { return null } }

test('ponte MCP: il file tolto o rimasto a un processo chiuso si ripubblica; quello di un\'istanza viva no', async () => {
  const env = setup()
  const bridge = createMcpBridge({ directory: env.data, getWindow: fakeWindow, getProjectPath: () => env.project, republishEveryMs: 20 })
  await bridge.start()
  try {
    fs.rmSync(env.file)
    await until(() => readPid(env.file) === process.pid)
    // Un processo che non esiste più (un'altra istanza uscita senza togliere il file).
    fs.writeFileSync(env.file, JSON.stringify({ port: 1, token: 'x', pid: 2 ** 22 + 12345 }))
    await until(() => readPid(env.file) === process.pid)
    fs.writeFileSync(env.file, JSON.stringify({ port: 1, token: 'x', pid: process.ppid }))
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(readPid(env.file), process.ppid)
  } finally { bridge.stop(); fs.rmSync(env.root, { recursive: true, force: true }) }
})

test('MCP: project_info dice se l\'editor è raggiungibile e, se no, in quale fase si ferma; il token non compare', async () => {
  await withServer(async (env, server) => {
    const status = async () => JSON.parse((await server.call('project_info')).text).editorBridge
    let found = await status()
    assert.deepEqual([found.reachable, found.code, found.editor], [false, 'bridge-file-missing', 'unknown'])
    assert.ok(found.checkedAt)
    fs.writeFileSync(env.file, 'non è json')
    assert.equal((await status()).code, 'bridge-file-invalid')
    const bridge = createMcpBridge({ directory: env.data, getWindow: fakeWindow, getProjectPath: () => env.project })
    await bridge.start()
    const published = JSON.parse(fs.readFileSync(env.file, 'utf8'))
    try {
      found = await status()
      assert.deepEqual([found.reachable, found.editor, found.project, found.editingEnabled], [true, 'ready', 'open', true])
      for (const file of [env.file, bridge.instanceFile]) fs.writeFileSync(file, JSON.stringify({ ...published, token: 'sbagliato-segreto' }))
      found = await status()
      assert.equal(found.code, 'bridge-unauthorized')
      assert.doesNotMatch(JSON.stringify(found), /sbagliato-segreto/)
    } finally { bridge.stop() }
    fs.writeFileSync(env.file, JSON.stringify(published))
    assert.equal((await status()).code, 'bridge-unreachable')
    const refused = await server.call('read_open_document', {})
    assert.match(refused.text, /does not seem to be running.*\[bridge-unreachable\]/s)
  })
})

test('due istanze: ognuna ha il suo file e toglie solo quello; l\'agente raggiunge quella con il suo progetto', async () => {
  await withServer(async (env, server) => {
    const answered = []
    const start = async (name, open, pid, mode) => {
      let bridge
      const window = { isDestroyed: () => false, webContents: { send: (_channel, { id }) => { answered.push(name); bridge.answer(id, { ok: true, text: name }) }, executeJavaScript: async () => true } }
      bridge = createMcpBridge({ directory: env.data, getWindow: () => window, getProjectPath: () => open, mode, pid, republishEveryMs: 20 })
      await bridge.start()
      return bridge
    }
    // I pid sono di processi vivi: quello del test e di chi l'ha avviato.
    const mine = await start('mia', env.project, process.ppid, 'production')
    const other = await start('altra', env.sources, process.pid, 'development')
    try {
      assert.equal((await server.call('read_open_document')).text, 'mia')
      let found = JSON.parse((await server.call('project_info')).text).editorBridge
      assert.deepEqual([found.pid, found.mode, found.project, found.instances], [process.ppid, 'production', 'open', 2])
      fs.rmSync(mine.instanceFile)
      await until(() => fs.existsSync(mine.instanceFile))
      // Un'istanza chiusa di forza lascia il file: lo toglie una di quelle aperte.
      const dead = path.join(env.data, 'bridges', `${2 ** 22 + 12345}.json`)
      fs.writeFileSync(dead, JSON.stringify({ port: 1, token: 'x', pid: 2 ** 22 + 12345 }))
      await until(() => !fs.existsSync(dead))
      // L'ultima avviata si chiude: toglie i suoi file, l'altra riprende anche quello comune.
      other.stop()
      assert.equal(fs.existsSync(other.instanceFile), false)
      assert.equal(fs.existsSync(mine.instanceFile), true)
      await until(() => readPid(env.file) === process.ppid)
      found = JSON.parse((await server.call('project_info')).text).editorBridge
      assert.deepEqual([found.pid, found.instances], [process.ppid, 1])
      assert.deepEqual(answered, ['mia'])
    } finally { mine.stop(); other.stop() }
  })
})

test('più finestre: la richiesta va a quella che mostra il progetto dell\'agente, non a quella in primo piano', async () => {
  await withServer(async (env, server) => {
    let bridge
    const windowNamed = (name) => ({ isDestroyed: () => false, webContents: { send: (_channel, { id }) => bridge.answer(id, { ok: true, text: name }), executeJavaScript: async () => true } })
    const front = windowNamed('in primo piano')
    const mine = windowNamed('con il progetto')
    bridge = createMcpBridge({ directory: env.data, getWindow: (project) => (project && path.resolve(project) === env.project ? mine : front), getProjectPath: (wanted) => wanted || env.sources })
    await bridge.start()
    try { assert.equal((await server.call('read_open_document')).text, 'con il progetto') } finally { bridge.stop() }
  })
})

test('MCP: search_files cerca nelle cartelle di riferimento, senza uscirne né permettere scritture', async () => {
  await withServer(async (env, server) => {
    const found = JSON.parse((await server.call('search_files', { pattern: 'class ClientLink', path: '@assets/', glob: '*.cs' })).text)
    assert.deepEqual(found.results, [{ path: '@assets/net/Link.cs', matches: 1 }])
    assert.equal(JSON.parse((await server.call('search_files', { pattern: 'ClientLink', path: '@assets/net', glob: '*.cs', output: 'lines' })).text).results[0].path, '@assets/net/Link.cs')
    for (const bad of ['@assets/../fuori.cs', '@assets/..', '@nessuno/']) assert.equal((await server.call('search_files', { pattern: 'ClientLink', path: bad, glob: '*.cs' })).error, true, bad)
    // `create_file` non raggiunge il riferimento: un percorso `@nome` è rifiutato.
    assert.equal((await server.call('create_file', { path: '@assets/nuovo.md' })).error, true)
    assert.equal(fs.existsSync(path.join(env.sources, 'nuovo.md')), false)
  })
})

test('MCP: le stesse letture in serie e in parallelo rispondono tutte; --trace registra durata ed esito senza contenuti', async () => {
  await withServer(async (env, server) => {
    fs.writeFileSync(path.join(env.sources, 'net', 'Big.cs'), `// contenuto-riservato\n${'int x;\n'.repeat(20000)}`)
    const calls = Array.from({ length: 60 }, () => () => server.call('read_document', { path: '@assets/net/Big.cs' }))
    for (const call of calls) assert.equal((await call()).error, false)
    assert.ok((await Promise.all(calls.map((call) => call()))).every((answer) => !answer.error && answer.text.includes('contenuto-riservato')))
    await until(() => (server.errors().match(/outcome=ok/g) || []).length === 120)
    assert.match(server.errors(), /concurrent=60 start/)
    assert.doesNotMatch(server.errors(), /contenuto-riservato|Big\.cs/)
  }, ['--trace'])
})

test('MCP via HTTP: la connessione inattiva resta aperta più a lungo di quanto la tengono i client', async () => {
  const env = setup()
  const token = 'segreto-di-prova-0123456789'
  const child = spawn(process.execPath, [path.join(__dirname, '../electron/mcp-server.cjs'), '--project', env.project, '--data', env.data, '--http', '--port', '0', '--token', token], { stdio: ['ignore', 'ignore', 'pipe'] })
  try {
    const url = await new Promise((resolve) => { child.stderr.on('data', (chunk) => { const found = /listening on (\S+)/.exec(String(chunk)); if (found) resolve(found[1]) }) })
    const answer = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) })
    assert.equal(answer.status, 200)
    assert.equal(answer.headers.get('keep-alive'), 'timeout=120')
  } finally {
    const exited = new Promise((resolve) => child.once('exit', resolve))
    child.kill()
    await exited
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('riscrittura rifiutata: si mostra che cosa è cambiato, e la nuova revisione solo insieme al diff', async () => {
  const { describeRevisionConflict, rememberRead } = await import('../src/lib/revisionConflict.js')
  const { documentRevision } = await import('../src/lib/documentRevision.js')
  const base = '# Titolo\n\nuno\ndue\ntre\n'
  const current = base.replace('due', 'due e mezzo')
  rememberRead(base)
  const shown = describeRevisionConflict(documentRevision(base), current)
  assert.match(shown, /-due\n\+due e mezzo/)
  assert.ok(shown.includes(`"${documentRevision(current)}"`))
  // Lettura sconosciuta o troppe differenze: nessuna revisione, si rilegge.
  for (const hidden of [describeRevisionConflict('altra', current), describeRevisionConflict(documentRevision(base), 'x\n'.repeat(5000))]) {
    assert.match(hidden, /read the document again/)
    assert.doesNotMatch(hidden, /Current revision/)
  }
})
