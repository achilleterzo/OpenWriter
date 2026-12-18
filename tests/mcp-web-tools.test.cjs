const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { createMcpBridge } = require('../electron/mcp-bridge.cjs')
const { createProjectFile } = require('../electron/project-file.cjs')

/**
 * Navigazione web dal server MCP: gli strumenti ci sono anche in sola lettura, passano dal ponte dell'app anche con le modifiche degli agenti spente,
 * e all'app arrivano solo i parametri previsti (mai una scheda scelta dall'agente).
 */
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-mcp-web-'))
  const project = path.join(root, 'P')
  fs.mkdirSync(path.join(project, '.ow'), { recursive: true })
  fs.writeFileSync(path.join(project, 'nota.md'), '# Nota\n')
  const data = path.join(root, 'data')
  fs.mkdirSync(data)
  fs.writeFileSync(path.join(data, 'projects.json'), JSON.stringify([{ path: project, openedAt: new Date().toISOString() }]))
  return { root, project, data }
}

function startServer({ project, data }, { readOnly }) {
  const child = spawn(process.execPath, [path.join(__dirname, '../electron/mcp-server.cjs'), '--project', project, '--data', data, ...(readOnly ? ['--read-only'] : [])], { stdio: ['pipe', 'pipe', 'pipe'] })
  const waiting = new Map()
  let buffer = ''
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let at
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, at)
      buffer = buffer.slice(at + 1)
      if (!line.trim()) continue
      const message = JSON.parse(line)
      waiting.get(message.id)?.(message)
    }
  })
  let id = 0
  const send = (method, params) => new Promise((resolve) => { const mine = ++id; waiting.set(mine, resolve); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: mine, method, params })}\n`) })
  return {
    ready: send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }),
    send,
    async call(name, args = {}) {
      const answer = await send('tools/call', { name, arguments: args })
      return { text: answer.result?.content?.[0]?.text ?? answer.error?.message ?? '', error: Boolean(answer.result?.isError || answer.error) }
    },
    stop: () => child.kill(),
  }
}

const WEB_TOOLS = ['web_search', 'web_open', 'browser_read', 'browser_follow_link', 'browser_screenshot']

for (const readOnly of [true, false]) {
  test(`MCP${readOnly ? ' in sola lettura' : ''}: gli strumenti web ci sono, aperti verso l'esterno e senza modifiche`, async () => {
    const env = setup()
    const server = startServer(env, { readOnly })
    try {
      const init = await server.ready
      assert.match(init.result.instructions, /web_search/)
      const { result } = await server.send('tools/list', {})
      for (const name of WEB_TOOLS) {
        const tool = result.tools.find((item) => item.name === name)
        assert.ok(tool, name)
        assert.equal(tool.annotations.openWorldHint, true, name)
        assert.equal(tool.annotations.readOnlyHint, true, name)
        assert.equal(tool.annotations.destructiveHint, false, name)
        // L'agente non sceglie la scheda: lavora sempre nella sua.
        assert.equal('tab' in tool.inputSchema.properties, false, name)
      }
      // Gli altri strumenti restano chiusi verso l'esterno.
      assert.equal(result.tools.find((item) => item.name === 'read_document').annotations.openWorldHint, false)
    } finally { server.stop(); fs.rmSync(env.root, { recursive: true, force: true }) }
  })
}

test('MCP: la navigazione passa dal ponte anche con le modifiche degli agenti spente, con i soli parametri previsti', async () => {
  const env = setup()
  const server = startServer(env, { readOnly: true })
  const received = []
  let bridge = null
  // La finestra finta risponde come farebbe l'interfaccia (mcpRequests.js).
  const window = { isDestroyed: () => false, webContents: { send: (_channel, request) => { received.push(request); setImmediate(() => bridge.answer(request.id, { ok: true, text: `PAGINA ${request.tool}` })) } } }
  bridge = createMcpBridge({ directory: env.data, getWindow: () => window, getProjectPath: () => env.project, isEnabled: () => false })
  await bridge.start()
  try {
    await server.ready
    assert.equal((await server.call('web_search', { query: 'faro', tab: 2 })).text, 'PAGINA web_search')
    assert.equal((await server.call('web_open', { url: 'https://example.com/', tab: 1, new_tab: true })).text, 'PAGINA web_open')
    assert.equal((await server.call('browser_read', { offset: 12000, tab: 'abc' })).text, 'PAGINA browser_read')
    assert.equal((await server.call('browser_read')).text, 'PAGINA browser_read')
    assert.equal((await server.call('browser_follow_link', { link: '3', tab: 1, user_tab: true })).text, 'PAGINA browser_follow_link')
    // user_tab (la scheda in primo piano dell'utente) passa solo quando è vero, e solo per leggere e fotografare.
    assert.equal((await server.call('browser_read', { user_tab: true })).text, 'PAGINA browser_read')
    assert.equal((await server.call('browser_read', { user_tab: false, offset: 0 })).text, 'PAGINA browser_read')
    assert.equal((await server.call('browser_read', { outline: true, user_tab: true })).text, 'PAGINA browser_read')
    assert.equal((await server.call('browser_read', { outline: false })).text, 'PAGINA browser_read')
    assert.deepEqual(received.map(({ tool, args }) => [tool, args]), [
      ['web_search', { query: 'faro' }],
      ['web_open', { url: 'https://example.com/' }],
      ['browser_read', { offset: 12000 }],
      ['browser_read', {}],
      ['browser_follow_link', { link: '3' }],
      ['browser_read', { user_tab: true }],
      ['browser_read', { offset: 0 }],
      ['browser_read', { outline: true, user_tab: true }],
      ['browser_read', {}],
    ])
  } finally { bridge.stop(); server.stop(); fs.rmSync(env.root, { recursive: true, force: true }) }
})

test('MCP: browser_screenshot restituisce le immagini dell\'app come contenuto immagine, con il selettore e senza', async () => {
  const env = setup()
  const server = startServer(env, { readOnly: true })
  const received = []
  let bridge = null
  const window = { isDestroyed: () => false, webContents: { send: (_channel, request) => {
    received.push(request.args)
    const images = request.args.selector ? [{ mime: 'image/png', data: 'QUFB' }, { mime: 'image/jpeg', data: 'QkJC' }] : [{ mime: 'image/png', data: 'Q0ND' }]
    setImmediate(() => bridge.answer(request.id, { ok: true, text: JSON.stringify({ text: 'SCHERMATA', images }) }))
  } } }
  bridge = createMcpBridge({ directory: env.data, getWindow: () => window, getProjectPath: () => env.project, isEnabled: () => false })
  await bridge.start()
  try {
    await server.ready
    const whole = await server.send('tools/call', { name: 'browser_screenshot', arguments: { selector: 'body', tab: 2 } })
    assert.deepEqual(whole.result.content, [
      { type: 'text', text: 'SCHERMATA' },
      { type: 'image', data: 'QUFB', mimeType: 'image/png' },
      { type: 'image', data: 'QkJC', mimeType: 'image/jpeg' },
    ])
    const visible = await server.send('tools/call', { name: 'browser_screenshot', arguments: {} })
    assert.deepEqual(visible.result.content.map((item) => item.type), ['text', 'image'])
    await server.send('tools/call', { name: 'browser_screenshot', arguments: { user_tab: true } })
    assert.deepEqual(received, [{ selector: 'body' }, {}, { user_tab: true }])
  } finally { bridge.stop(); server.stop(); fs.rmSync(env.root, { recursive: true, force: true }) }
})

test('Schermata di un elemento: un elemento alto si divide in parti dall\'alto in basso, oltre il limite si taglia', () => {
  const { planTiles, TILE_HEIGHT, MAX_HEIGHT } = require('../electron/page-capture.cjs')
  assert.deepEqual(planTiles({ x: 10.4, y: 20.6, width: 300.2, height: 100 }), { tiles: [{ x: 10, y: 20, width: 301, height: 100 }], truncated: false })
  const page = planTiles({ x: 0, y: 0, width: 1100, height: TILE_HEIGHT * 2 + 50 })
  assert.deepEqual(page.tiles.map((tile) => [tile.y, tile.height]), [[0, TILE_HEIGHT], [TILE_HEIGHT, TILE_HEIGHT], [TILE_HEIGHT * 2, 50]])
  assert.equal(page.truncated, false)
  const long = planTiles({ x: 0, y: 0, width: 1100, height: MAX_HEIGHT * 3 })
  assert.equal(long.tiles.reduce((sum, tile) => sum + tile.height, 0), MAX_HEIGHT)
  assert.equal(long.truncated, true)
  assert.deepEqual(planTiles({ x: 0, y: 0, width: 0, height: 500 }), { tiles: [], truncated: false })
})

test('Schermata di un elemento: la pagina si scorre a pezzi alti quanto l\'area visibile, senza buchi', () => {
  const { planSegments } = require('../electron/page-capture.cjs')
  assert.deepEqual(planSegments(100, 1500, 600), [
    { scrollTo: 100, from: 100, to: 700 },
    { scrollTo: 700, from: 700, to: 1300 },
    { scrollTo: 1300, from: 1300, to: 1500 },
  ])
  assert.deepEqual(planSegments(0, 300, 669.6), [{ scrollTo: 0, from: 0, to: 300 }])
})

test('Il ponte rifiuta ancora le modifiche ai documenti quando sono spente, ma lascia passare la navigazione', async () => {
  const env = setup()
  const received = []
  let bridge = null
  const window = { isDestroyed: () => false, webContents: { send: (_channel, request) => { received.push(request.tool); setImmediate(() => bridge.answer(request.id, { ok: true, text: 'ok' })) } } }
  bridge = createMcpBridge({ directory: env.data, getWindow: () => window, getProjectPath: () => env.project, isEnabled: () => false })
  await bridge.start()
  try {
    const { port, token } = JSON.parse(fs.readFileSync(bridge.bridgeFile, 'utf8'))
    const call = async (tool, args) => {
      const response = await fetch(`http://127.0.0.1:${port}/call`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ tool, arguments: args, project: env.project }) })
      return { status: response.status, body: await response.json() }
    }
    const edit = await call('replace_text', { find: 'a', replace: 'b' })
    assert.equal(edit.status, 403)
    const browse = await call('web_search', { query: 'faro' })
    assert.equal(browse.status, 200)
    assert.equal(browse.body.ok, true)
    assert.deepEqual(received, ['web_search'])
  } finally { bridge.stop(); fs.rmSync(env.root, { recursive: true, force: true }) }
})

test('Isolamento web del progetto: vuoto di default (segue quello generale), on/off si salvano, i valori strani si scartano', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-isolation-'))
  try {
    const file = createProjectFile({ getProjectPath: () => directory })
    file.initialize()
    assert.equal(file.getSettings().ai.webIsolation, '')
    const base = { name: 'P', ai: { context: '' }, spellcheck: { languages: [] } }
    assert.equal(file.saveSettings({ ...base, ai: { context: '', webIsolation: 'off' } }).ai.webIsolation, 'off')
    // Chi salva senza indicarlo (es. la copia del contesto) lascia la scelta com'è.
    assert.equal(file.saveSettings({ ...base }).ai.webIsolation, 'off')
    assert.equal(file.saveSettings({ ...base, ai: { context: '', webIsolation: 'on' } }).ai.webIsolation, 'on')
    assert.equal(file.saveSettings({ ...base, ai: { context: '', webIsolation: 'sometimes' } }).ai.webIsolation, '')
  } finally { fs.rmSync(directory, { recursive: true, force: true }) }
})

test('Isolamento web efficace: la scelta del progetto vince, altrimenti vale quella generale', async () => {
  const { resolveWebIsolation } = await import('../src/lib/webIsolation.js')
  assert.equal(resolveWebIsolation('', true), true)
  assert.equal(resolveWebIsolation('', false), false)
  assert.equal(resolveWebIsolation(undefined, true), true)
  assert.equal(resolveWebIsolation('on', false), true)
  assert.equal(resolveWebIsolation('off', true), false)
})

test('Schema della pagina: lo script è un\'espressione eseguibile a sé e il testo dà una riga rientrata per parte, con il selettore', async () => {
  const { OUTLINE_SCRIPT, formatOutline } = await import('../src/lib/pageOutline.js')
  assert.doesNotThrow(() => new Function(`return ${OUTLINE_SCRIPT}`))
  const text = formatOutline({ number: 2, shortId: 'abc123' }, {
    title: 'Pagina', url: 'https://example.com/', more: 3,
    items: [
      { depth: 0, tag: 'main', label: '', width: 1300, height: 9000, selector: 'main' },
      { depth: 1, tag: 'section', label: 'Interviews', width: 1324, height: 1032, selector: 'section.section:nth-of-type(4)' },
    ],
  }, 'AVVISO')
  assert.equal(text.split('\n')[0], 'AVVISO')
  assert.match(text, /\[Tab 2 \(abc123\)\] Pagina — https:\/\/example\.com\//)
  assert.match(text, /\n- main \(1300x9000\) — main\n {2}- section “Interviews” \(1324x1032\) — section\.section:nth-of-type\(4\)\n/)
  assert.match(text, /3 more parts not listed/)
  assert.match(formatOutline({ number: 1, shortId: 'x' }, { items: [] }, 'A'), /use "body" for the whole page/)
})

test('Permessi sulla scheda dell\'utente: pagina esatta o dominio esatto, salvati, revocabili; i valori strani non contano', async () => {
  const { agentTabAllowed, allowAgentTab, revokeAgentTab, readAgentTabAccess, parseAgentTabAccess, hostOf } = await import('../src/lib/agentTabAccess.js')
  assert.equal(hostOf('https://WWW.Example.com/a?b#c'), 'www.example.com')
  assert.equal(hostOf('file:///C:/x.html'), '')
  assert.deepEqual(parseAgentTabAccess('non json'), { pages: [], domains: [] })
  assert.deepEqual(parseAgentTabAccess('{"pages":["a",3,"a"],"domains":"x"}'), { pages: ['a'], domains: [] })
  assert.equal(agentTabAllowed('https://example.com/news'), false)
  assert.equal(allowAgentTab('page', 'https://example.com/news'), true)
  assert.equal(agentTabAllowed('https://example.com/news'), true)
  assert.equal(agentTabAllowed('https://example.com/news#top'), false)
  assert.equal(agentTabAllowed('https://example.com/other'), false)
  assert.equal(allowAgentTab('domain', 'https://shop.example.org/cart'), true)
  assert.equal(agentTabAllowed('https://shop.example.org/anything'), true)
  assert.equal(agentTabAllowed('https://example.org/'), false)
  assert.equal(agentTabAllowed('https://evil.shop.example.org/'), false)
  assert.equal(allowAgentTab('domain', 'about:blank'), false)
  assert.deepEqual(readAgentTabAccess(), { pages: ['https://example.com/news'], domains: ['shop.example.org'] })
  revokeAgentTab('domain', 'shop.example.org')
  revokeAgentTab('page', 'https://example.com/news')
  assert.deepEqual(readAgentTabAccess(), { pages: [], domains: [] })
})

test('Permessi inseriti a mano: un dominio dal nome o da un indirizzo, una pagina da un indirizzo (https se manca); il resto è rifiutato', async () => {
  const { normalizeAgentTabEntry, addAgentTabEntry, readAgentTabAccess, revokeAgentTab } = await import('../src/lib/agentTabAccess.js')
  assert.equal(normalizeAgentTabEntry('domain', 'Example.COM'), 'example.com')
  assert.equal(normalizeAgentTabEntry('domain', 'https://www.example.com/a/b?c'), 'www.example.com')
  assert.equal(normalizeAgentTabEntry('page', 'example.com/news'), 'https://example.com/news')
  assert.equal(normalizeAgentTabEntry('page', 'http://example.com/a#b'), 'http://example.com/a#b')
  for (const bad of ['', 'localhost', 'not a domain', 'ftp://example.com/', 'file:///C:/x', 'javascript:alert(1)', '.com']) assert.equal(normalizeAgentTabEntry('domain', bad), '', bad)
  assert.equal(addAgentTabEntry('domain', 'nope'), '')
  assert.equal(addAgentTabEntry('domain', 'https://news.example.net/x'), 'news.example.net')
  assert.equal(addAgentTabEntry('domain', 'news.example.net'), 'news.example.net')
  assert.deepEqual(readAgentTabAccess().domains, ['news.example.net'])
  revokeAgentTab('domain', 'news.example.net')
})
