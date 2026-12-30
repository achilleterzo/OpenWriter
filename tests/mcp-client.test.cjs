const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createMcpServersStore, launchHash } = require('../electron/mcp-servers-store.cjs')
const { createMcpClient } = require('../electron/mcp-client.cjs')
const { createMcpService, toolName, MAX_RESULT_CHARS } = require('../electron/mcp-service.cjs')

// "Cifratura" di prova: reversibile, non in chiaro nel file.
const secrets = { available: () => true, encrypt: (text) => Buffer.from(text, 'utf8').reverse().toString('base64'), decrypt: (value) => Buffer.from(value, 'base64').reverse().toString('utf8') }
const fake = path.join(__dirname, 'fixtures', 'fake-mcp-server.cjs')

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-mcp-'))
  const data = path.join(root, 'data')
  const parent = path.join(root, 'parent')
  const project = path.join(parent, 'child')
  fs.mkdirSync(path.join(project, '.ow'), { recursive: true })
  fs.mkdirSync(path.join(parent, '.ow'), { recursive: true })
  const store = createMcpServersStore({ directory: data, secrets, getChain: (dir) => (path.resolve(dir) === path.resolve(project) ? [parent, project] : [dir]) })
  return { root, data, parent, project, store }
}
const stdio = (extra = {}) => ({ name: 'Fake', type: 'stdio', command: process.execPath, args: [fake], ...extra })

test('mcp: configurazione non valida o con comando mancante si rifiuta; i nomi delle credenziali si ripuliscono', () => {
  const { store } = setup()
  assert.throws(() => store.save({ server: { name: '', type: 'stdio', command: 'x' } }))
  assert.throws(() => store.save({ server: { name: 'a', type: 'stdio', command: '' } }))
  assert.throws(() => store.save({ server: { name: 'a', type: 'http', url: 'ftp://x' } }))
  const saved = store.save({ server: stdio({ envNames: ['OK_1', '1bad', 'a b'] }), credentials: { env: { OK_1: 'v' } } })
  assert.deepEqual(saved.envNames, ['OK_1'])
})

test('mcp: le credenziali stanno cifrate fuori dalla configurazione, anche per un server di progetto', () => {
  const { store, data, project } = setup()
  store.save({ project, server: stdio(), credentials: { env: { FAKE_TOKEN: 'super-secret' } } })
  assert.ok(!fs.readFileSync(path.join(project, '.ow', 'mcp.json'), 'utf8').includes('super-secret'), 'il progetto non ha la credenziale')
  assert.ok(!fs.readFileSync(path.join(data, 'mcp-secrets.json'), 'utf8').includes('super-secret'), 'il file dei segreti è cifrato')
  assert.deepEqual(store.list(project).project[0].envNames, ['FAKE_TOKEN'])
  assert.equal(store.list(project).project[0].missingCredentials, false)
})

test('mcp: un server di progetto non è usabile finché non si conferma, e si richiede se cambia', () => {
  const { store, project } = setup()
  const saved = store.save({ project, server: stdio() })
  assert.equal(store.active(project)[0].state, 'untrusted')
  store.trust(project, saved.id)
  assert.equal(store.active(project)[0].state, 'ready')
  store.save({ project, server: { ...stdio(), id: saved.id, args: [fake, '--other'] } })
  assert.equal(store.active(project)[0].state, 'untrusted', 'comando cambiato: serve una nuova conferma')
  store.trust(project, saved.id)
  store.save({ project, server: { ...stdio(), id: saved.id, args: [fake, '--other'], alwaysAsk: true } })
  assert.equal(store.active(project)[0].state, 'ready', 'cambiare solo la richiesta di conferma non toglie la fiducia')
})

test('mcp: un progetto copiato senza le credenziali si apre e il server risulta "credenziali mancanti"', () => {
  const { store, data, project } = setup()
  const saved = store.save({ project, server: stdio(), credentials: { env: { FAKE_TOKEN: 'x' } } })
  store.trust(project, saved.id)
  fs.rmSync(path.join(data, 'mcp-secrets.json'))
  assert.equal(store.active(project)[0].state, 'missing-credentials')
})

test('mcp: un sotto-progetto eredita i server del padre; sul nome uguale vince il più vicino', () => {
  const { store, parent, project } = setup()
  store.save({ project: parent, server: stdio({ name: 'Docs' }) })
  store.save({ project: parent, server: stdio({ name: 'Wiki' }) })
  store.save({ project, server: stdio({ name: 'docs', args: [fake, 'child'] }) })
  const list = store.list(project).project
  assert.equal(list.length, 2)
  assert.equal(list.find((server) => server.name.toLowerCase() === 'docs').origin, project)
  assert.equal(list.find((server) => server.name === 'Wiki').inherited, true)
})

test('mcp: i server globali valgono nel progetto finché non li si spegne', () => {
  const { store, project } = setup()
  const one = store.save({ server: stdio({ name: 'One' }) })
  const two = store.save({ server: stdio({ name: 'Two' }) })
  assert.deepEqual(store.active(project).map((entry) => entry.server.name), ['One', 'Two'])
  store.setUse(project, [one.id, 'sconosciuto'])
  assert.deepEqual(store.active(project).map((entry) => entry.server.name), ['One'])
  assert.deepEqual(store.list(project).use, [one.id])
  void two
})

test('mcp: nomi degli strumenti per il modello (prefisso, caratteri ammessi, lunghezza)', () => {
  assert.equal(toolName('docs', 'read file'), 'docs__read_file')
  assert.ok(toolName('docs', 'x'.repeat(100)).length <= 64)
})

test('mcp: con un server vero ogni servizio offre elenca e chiama, e il permesso vale per il servizio', async (context) => {
  const { store, project } = setup()
  const asked = []
  const client = createMcpClient()
  context.after(() => client.closeAll())
  let answer = 'once'
  const service = createMcpService({ store, client, confirm: async (request) => { asked.push(request); return answer } })
  const run = (tool, args = {}, options) => service.call(project, 'fake__call_tool', { tool, arguments: args }, options)
  const permission = () => store.list(project).project[0].permission

  const saved = store.save({ project, server: stdio({ enabledTools: ['echo', 'write', 'big', 'fail'] }), credentials: { env: { FAKE_TOKEN: 'tok-123' } } })
  // Non confermato: nessuno strumento al modello, e si segnala il perché.
  let offered = await service.tools(project)
  assert.equal(offered.tools.length, 0)
  assert.deepEqual(offered.problems, [{ server: 'Fake', state: 'untrusted' }])
  await assert.rejects(service.test(project, saved.id), /not been confirmed/)

  store.trust(project, saved.id)
  offered = await service.tools(project)
  assert.deepEqual(offered.tools.map((tool) => tool.name), ['fake__list_tools', 'fake__call_tool'])
  assert.match(await service.call(project, 'fake__list_tools', {}), /4 of 4 tools/)
  assert.match(await service.call(project, 'fake__list_tools', { query: 'echo' }), /1 of 4 tools/)
  assert.match(await service.call(project, 'fake__list_tools', { tool: 'echo' }), /Parameters \(JSON schema\)/)
  await assert.rejects(service.call(project, 'fake__list_tools', { tool: 'env' }), /No tool named/)
  assert.equal(asked.length, 0, 'elencare non chiede il permesso')

  // Una volta: la chiamata dopo richiede. Anche uno strumento di sola lettura chiede.
  assert.equal(await run('echo', { text: 'ciao' }), 'echo: ciao')
  assert.equal(await run('write', { value: 'a' }), 'wrote a')
  assert.equal(asked.length, 2)
  assert.deepEqual(asked[1].args, { value: 'a' })
  answer = false
  await assert.rejects(run('write', { value: 'b' }), /did not allow/)

  // Questa sessione: vale per la conversazione, non per le altre.
  asked.length = 0
  answer = 'session'
  await run('write', { value: 'c' }, { session: 'one' })
  await run('echo', { text: 'x' }, { session: 'one' })
  assert.equal(asked.length, 1)
  answer = false
  await assert.rejects(run('echo', { text: 'x' }, { session: 'two' }), /did not allow/)
  assert.equal(permission(), 'ask')

  // «Approva per me»: nessuna domanda.
  asked.length = 0
  await run('write', { value: 'auto' }, { autoApprove: true })
  assert.equal(asked.length, 0)

  // Sempre, e poi revocato dalle impostazioni (con lui cade anche il permesso di sessione).
  answer = 'always'
  await run('write', { value: 'd' })
  answer = false
  await run('write', { value: 'e' })
  assert.equal(permission(), 'always')
  service.setPermission(project, saved.id, 'ask')
  await assert.rejects(run('write', { value: 'f' }, { session: 'one' }), /did not allow/)

  // Un risultato lungo si taglia; un errore dello strumento arriva come errore; uno strumento non acceso non si chiama.
  answer = 'once'
  assert.ok((await run('big')).length < MAX_RESULT_CHARS + 100)
  await assert.rejects(run('fail'), /something went wrong/)
  await assert.rejects(run('env'), /not available/)

  // Mai: il servizio si spegne (nemmeno «Approva per me» vale) finché non lo si riaccende dalle impostazioni.
  answer = 'never'
  await assert.rejects(run('echo', { text: 'x' }), /turned this service off/)
  assert.equal(permission(), 'never')
  await assert.rejects(run('echo', { text: 'x' }, { autoApprove: true }), /turned this service off/)
  offered = await service.tools(project)
  assert.deepEqual(offered, { tools: [], problems: [{ server: 'Fake', state: 'denied' }] })
  // Vale per quel progetto: in un altro si chiede di nuovo.
  assert.equal(store.permission(path.join(project, '..', 'altro'), `p:${saved.id}`, ''), 'ask')
  service.setPermission(project, saved.id, 'ask')
  assert.equal((await service.tools(project)).tools.length, 2)

  // «Chiedi ogni volta»: né «Approva per me» né un permesso dato prima valgono.
  service.setPermission(project, saved.id, 'always')
  store.save({ project, server: { ...stdio({ enabledTools: ['echo'] }), id: saved.id, alwaysAsk: true } })
  store.trust(project, saved.id)
  await service.tools(project)
  answer = 'once'
  asked.length = 0
  await run('echo', { text: 'x' }, { autoApprove: true })
  await run('echo', { text: 'y' })
  assert.equal(asked.length, 2)
  assert.equal(asked[0].everyTime, true)
})

test('mcp: la credenziale arriva al processo del server come variabile d\'ambiente e un server inesistente dà un errore chiaro', async (context) => {
  const { store, project } = setup()
  const client = createMcpClient()
  context.after(() => client.closeAll())
  const service = createMcpService({ store, client, confirm: async () => 'once' })
  const saved = store.save({ project, server: stdio({ enabledTools: ['env'] }), credentials: { env: { FAKE_TOKEN: 'tok-123' } } })
  store.trust(project, saved.id)
  await service.tools(project)
  assert.equal(await service.call(project, 'fake__call_tool', { tool: 'env' }), 'tok-123')

  const broken = store.save({ project, server: { name: 'Broken', type: 'stdio', command: process.execPath, args: ['-e', 'process.exit(1)'], enabledTools: ['x'] } })
  store.trust(project, broken.id)
  const result = await service.tools(project)
  assert.deepEqual(result.problems, [], 'un server spento non è un problema finché non lo si usa')
  assert.ok(result.tools.some((tool) => tool.name === 'broken__call_tool'), 'resta offerto al modello')
  await assert.rejects(service.call(project, 'broken__call_tool', { tool: 'x' }), /"Broken" is not available right now.*probably not open/)
  assert.match(await service.call(project, 'fake__list_tools', {}), /tools/, 'gli altri server restano')

  // L'esito di ogni collegamento resta salvato: strumenti già letti per il server che risponde, errore per quello spento (con gli strumenti di prima).
  const listed = store.list(project).project
  const okStatus = listed.find((server) => server.id === saved.id).status
  assert.equal(okStatus.ok, true)
  assert.ok(okStatus.tools.some((tool) => tool.name === 'echo'), 'gli strumenti letti si conservano per le impostazioni')
  const badStatus = listed.find((server) => server.id === broken.id).status
  assert.equal(badStatus.ok, false)
  assert.ok(badStatus.error)
  assert.equal(await service.check(project, broken.id), true)
  assert.equal(store.list(project).project.find((server) => server.id === broken.id).status.ok, false)
  store.remove({ project, id: broken.id })
  assert.equal(store.list(project).project.some((server) => server.id === broken.id), false)
})

test('mcp-client: un avvio con la vecchia configurazione non si presta a chi ne ha una nuova', async () => {
  const opened = []
  const closed = []
  const sdk = () => ({
    Client: class { constructor() { this.id = opened.length } async connect() { await new Promise((resolve) => setTimeout(resolve, 30)) } async close() { closed.push(this.id) } async listTools() { return { tools: [] } } async callTool() { return { content: [] } } },
    stdio: { StdioClientTransport: class { constructor(options) { opened.push(options.args[0]) } }, getDefaultEnvironment: () => ({}) },
    http: class {},
  })
  const client = createMcpClient({ loadSdkImpl: sdk })
  const entry = (hash) => ({ key: 'k', hash, env: {}, server: { type: 'stdio', command: 'x', args: [hash] } })
  const [old, fresh] = await Promise.all([
    client.listTools(entry('old')).catch(() => null),
    new Promise((resolve) => setTimeout(resolve, 5)).then(() => client.callTool(entry('new'), 't').catch((error) => error)),
  ])
  void old; void fresh
  assert.deepEqual(opened, ['old', 'new'], 'la configurazione nuova ha aperto il suo collegamento')
  assert.equal(client.openConnections(), 1, 'resta solo quello nuovo')
  await client.closeAll()
})

test('mcp-client: una sessione dimenticata dal server si riapre e la richiesta si ripete una volta', async () => {
  let opened = 0
  class FakeClient {
    constructor() { this.id = (opened += 1) }
    async connect() {}
    async close() {}
    async listTools() { if (this.id === 1) throw new Error('Streamable HTTP error: Error POSTing to endpoint: {"error":"MCP session not found"}'); return { tools: [{ name: 'a' }] } }
  }
  const client = createMcpClient({ loadSdkImpl: () => ({ Client: FakeClient, stdio: {}, http: class {} }) })
  const entry = { key: 'g:x', hash: 'h', server: { type: 'http', url: 'http://127.0.0.1:1/mcp' }, headers: {} }
  assert.deepEqual((await client.listTools(entry)).map((tool) => tool.name), ['a'])
  assert.equal(opened, 2, 'la connessione scaduta è stata sostituita')
})

test('mcp: un progetto sceglie gli strumenti di un server del computer al posto della selezione generale', async (context) => {
  const { store, project } = setup()
  const client = createMcpClient()
  context.after(() => client.closeAll())
  const service = createMcpService({ store, client, confirm: async () => 'once' })
  const global = store.save({ server: stdio({ name: 'Shared', enabledTools: ['echo', 'write'] }), credentials: { env: { FAKE_TOKEN: 'tok' } } })
  store.setUse(project, [global.id])
  const names = async () => {
    if (!(await service.tools(project)).tools.length) return []
    return (await service.call(project, 'shared__list_tools', {})).split('\n').filter((line) => line.startsWith('- ')).map((line) => `shared__${line.slice(2).split(/[ :]/)[0]}`).sort()
  }
  assert.deepEqual(await names(), ['shared__echo', 'shared__write'], 'senza scelta del progetto vale quella generale')
  assert.equal(store.list(project).global[0].projectTools, null)

  store.setProjectTools(project, global.id, ['echo'])
  assert.deepEqual(await names(), ['shared__echo'])
  await assert.rejects(service.call(project, 'shared__call_tool', { tool: 'write' }), /not available/)
  const listed = store.list(project).global[0]
  assert.deepEqual(listed.projectTools, ['echo'])
  assert.deepEqual(listed.effectiveTools, ['echo'])
  assert.deepEqual(listed.enabledTools, ['echo', 'write'], 'la selezione generale non cambia')
  assert.deepEqual(store.list(null).global[0].effectiveTools, ['echo', 'write'], 'fuori dal progetto vale la generale')

  store.setProjectTools(project, global.id, [])
  assert.deepEqual(await names(), [], 'una scelta vuota non offre nulla')
  store.setProjectTools(project, global.id, null)
  assert.deepEqual(await names(), ['shared__echo', 'shared__write'])
  assert.equal(JSON.parse(fs.readFileSync(path.join(project, '.ow', 'mcp.json'), 'utf8')).tools, undefined)
  assert.throws(() => store.setProjectTools(project, 'nope-nope', []), /not found/)
})

test('servizi: quelli del computer valgono in ogni progetto salvo quelli spenti, e il sotto-progetto può riaccendere', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-off-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const outer = path.join(base, 'p')
  const inner = path.join(outer, 'sub')
  fs.mkdirSync(inner, { recursive: true })
  const store = createMcpServersStore({ directory: path.join(base, 'data'), secrets: { available: () => false }, getChain: (project) => (project === inner ? [outer, inner] : [project]) })
  const one = store.save({ server: { name: 'Uno', type: 'http', url: 'https://uno.example/mcp' } })
  assert.deepEqual(store.list(outer).use, [one.id])
  store.setUse(outer, [])
  const two = store.save({ server: { name: 'Due', type: 'http', url: 'https://due.example/mcp' } })
  assert.deepEqual(store.list(outer).use, [two.id], 'uno aggiunto dopo è attivo; quello spento resta spento')
  assert.deepEqual(store.list(inner).use, [two.id])
  store.setUse(inner, [one.id, two.id])
  assert.deepEqual(store.list(inner).use, [one.id, two.id])
  assert.deepEqual(store.active(outer).map((entry) => entry.server.id), [two.id])
})

test('mcp: «sempre» e «mai» per un server del computer valgono nel progetto in cui si sono scelti', () => {
  const { store, project } = setup()
  const other = path.join(project, '..', 'altro')
  const saved = store.save({ server: stdio({ name: 'Shared' }) })
  const shown = (directory) => store.list(directory).global[0].permission
  store.setPermission(project, `g:${saved.id}`, launchHash(saved), 'never')
  assert.equal(shown(project), 'never')
  assert.equal(shown(other), 'ask')
  assert.equal(shown(null), 'ask')
})
