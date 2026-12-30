const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { writeFileAtomic } = require('./atomic-write.cjs')
const { samePath } = require('./path-compare.cjs')

/**
 * Ponte tra il server MCP (un altro processo, avviato dall'agente) e l'app aperta: serve a far modificare i documenti aperti nell'editor,
 * così le modifiche arrivano come "da rivedere" (accetta/rifiuta) invece di toccare il file.
 *
 * L'app ascolta solo su 127.0.0.1, su una porta casuale, e scrive porta e token nei propri dati (leggibili solo dall'utente). Il server MCP li legge e chiama
 * POST /call con il token. Ogni richiesta passa all'interfaccia (renderer), che esegue lo strumento sull'editor e risponde. Si accettano solo gli strumenti
 * elencati in ALLOWED e solo per il progetto aperto nell'app.
 *
 * Più istanze possono condividere la cartella dati (versione installata e di sviluppo): ognuna ha il suo file `bridges/<pid>.json`, e il server MCP sceglie
 * quella che ha aperto il progetto dell'agente. `mcp-bridge.json` resta per i server di una versione precedente, che conoscono solo quello: è di una sola istanza.
 * Ogni istanza ripubblica a intervalli i file che mancano (senza, resterebbe aperta ma irraggiungibile), toglie quelli dei processi chiusi e, uscendo, solo i suoi.
 */
// Navigazione web degli agenti: si fa nella scheda di lavoro dell'agente nell'app (vedi mcpRequests.js), non tocca i documenti.
const BROWSING = new Set(['web_search', 'web_open', 'browser_read', 'browser_follow_link', 'browser_screenshot'])
const ALLOWED = new Set(['read_open_document', 'replace_text', 'insert_text', 'replace_document', 'open_document', 'open_project', 'ask_agent', 'dirty_documents', 'search_knowledge', 'open_workspace', 'save_web_reference', 'refresh_web_reference', ...BROWSING])
// Strumenti che l'app esegue da sé (`localTools`, nel processo principale: non passano dall'interfaccia) e che non toccano i documenti: valgono anche con le modifiche degli agenti spente.
const LOCAL = new Set(['search_knowledge', 'open_workspace'])
// Strumenti che non dipendono dal progetto aperto nell'app (anzi, lo cambiano).
const ANY_PROJECT = new Set(['open_project'])
const MAX_BODY_BYTES = 8 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 120_000
const REPUBLISH_EVERY_MS = 3_000
const RENDERER_PROBE_MS = 2_000

// Il segnale 0 non fa nulla al processo: dice solo se esiste (EPERM = esiste ma è di un altro utente).
function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch (error) { return error.code === 'EPERM' }
}

function createMcpBridge({ directory, getWindow, getProjectPath, isEnabled = () => true, localTools = {}, mode = 'production', pid = process.pid, republishEveryMs = REPUBLISH_EVERY_MS }) {
  const bridgeFile = path.join(directory, 'mcp-bridge.json')
  const instancesDirectory = path.join(directory, 'bridges')
  const instanceFile = path.join(instancesDirectory, `${pid}.json`)
  const startedAt = new Date().toISOString()
  const token = crypto.randomBytes(24).toString('hex')
  const pending = new Map()
  let counter = 0
  let server = null
  let queue = Promise.resolve()
  let watcher = null

  const sameProject = samePath

  // Una richiesta alla volta: due modifiche dello stesso documento non si sovrappongono.
  // La finestra è quella che mostra `project`: con più finestre quella in primo piano può avere un altro progetto, e altri documenti.
  function dispatch(tool, args, project) {
    const run = () => new Promise((resolve, reject) => {
      const window = getWindow(project)
      if (!window || window.isDestroyed()) { reject(new Error('The OpenWriter window is not available')); return }
      counter += 1
      const id = counter
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('OpenWriter did not answer in time')) }, REQUEST_TIMEOUT_MS)
      pending.set(id, { resolve, reject, timer })
      window.webContents.send('mcp:request', { id, tool, args })
    })
    const result = queue.then(run, run)
    queue = result.catch(() => {})
    return result
  }

  // Risposta dell'interfaccia: { ok, text } oppure { ok: false, error }.
  function answer(id, payload) {
    const entry = pending.get(id)
    if (!entry) return
    pending.delete(id)
    clearTimeout(entry.timer)
    if (payload && payload.ok) entry.resolve(String(payload.text ?? ''))
    else entry.reject(new Error(String(payload?.error || 'The request failed')))
  }

  function rejectAll(reason) {
    for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(new Error(reason)) }
    pending.clear()
  }

  const reply = (response, status, body) => {
    const text = JSON.stringify(body)
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-store' })
    response.end(text)
  }

  // Diagnosi per `project_info`: il ponte risponde (è la richiesta stessa), e l'interfaccia che esegue le modifiche risponde? `unknown` = non verificabile.
  async function probeEditor(project) {
    const window = getWindow(project)
    if (!window || window.isDestroyed()) return 'unavailable'
    if (!window.webContents.executeJavaScript) return 'unknown'
    let timer
    try {
      return await Promise.race([
        window.webContents.executeJavaScript('true').then(() => 'ready'),
        new Promise((resolve) => { timer = setTimeout(() => resolve('not-responding'), RENDERER_PROBE_MS) }),
      ])
    } catch { return 'not-responding' } finally { clearTimeout(timer) }
  }

  // `probe: false` (la scelta tra più istanze) non interroga l'interfaccia.
  async function status(project, { probe = true } = {}) {
    const open = getProjectPath(project)
    return JSON.stringify({ pid, mode, startedAt, ...(probe ? { editor: await probeEditor(open) } : {}), project: !open ? 'none' : project && sameProject(project, open) ? 'open' : 'other', editingEnabled: Boolean(isEnabled()) })
  }

  async function onRequest(request, response) {
    // Solo chiamate dirette del server MCP: niente pagine web (Origin) e solo il nostro indirizzo (contro il DNS rebinding).
    const port = server.address().port
    if (request.headers.origin || ![`127.0.0.1:${port}`, `localhost:${port}`].includes(String(request.headers.host || '').toLowerCase())) { reply(response, 403, { ok: false, error: 'Forbidden' }); return }
    const given = String(request.headers.authorization || '')
    const expected = `Bearer ${token}`
    if (given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) { reply(response, 401, { ok: false, error: 'Unauthorized' }); return }
    if (request.method !== 'POST' || request.url !== '/call') { reply(response, 404, { ok: false, error: 'Not found' }); return }

    let body = ''
    let size = 0
    for await (const chunk of request) {
      size += chunk.length
      if (size > MAX_BODY_BYTES) { reply(response, 413, { ok: false, error: 'The request is too large' }); return }
      body += chunk
    }
    let message
    try { message = JSON.parse(body) } catch { reply(response, 400, { ok: false, error: 'Invalid JSON' }); return }
    if (message.tool === 'bridge_status') { reply(response, 200, { ok: true, text: await status(message.project, message.arguments || {}) }); return }
    if (!ALLOWED.has(message.tool)) { reply(response, 400, { ok: false, error: `Unknown tool: ${message.tool}` }); return }
    // La navigazione non modifica nulla: vale anche con le modifiche degli agenti spente (la decide l'interruttore «Navigazione web» del progetto).
    if (!LOCAL.has(message.tool) && !BROWSING.has(message.tool) && !isEnabled()) { reply(response, 403, { ok: false, error: 'Editing by agents is turned off in OpenWriter (Settings > Agents (MCP))' }); return }
    // Con più finestre il progetto «aperto» è quello che l'agente chiede, se una finestra lo mostra (altrimenti vale quello della finestra in primo piano).
    const open = getProjectPath(message.project)
    // Gli strumenti locali di sola lettura (la ricerca) non dipendono dal progetto aperto: ricevono quello da cui cerca l'agente e decidono da sé.
    const wide = LOCAL.has(message.tool)
    if (!wide && !open && !ANY_PROJECT.has(message.tool)) { reply(response, 409, { ok: false, error: 'No project is open in OpenWriter' }); return }
    if (!wide && !ANY_PROJECT.has(message.tool) && !sameProject(message.project, open)) { reply(response, 409, { ok: false, error: `The project open in OpenWriter is "${open}", not the one this agent is working on: open the right project in OpenWriter first` }); return }
    try {
      const given = message.arguments && typeof message.arguments === 'object' ? message.arguments : {}
      if (LOCAL.has(message.tool) && !localTools[message.tool]) throw new Error(`Unknown tool: ${message.tool}`)
      const text = LOCAL.has(message.tool) ? await localTools[message.tool](given, { project: message.project || null, granted: Array.isArray(message.granted) ? message.granted.filter((item) => typeof item === 'string') : [] }) : await dispatch(message.tool, given, ANY_PROJECT.has(message.tool) ? String(given.path || '') : open)
      reply(response, 200, { ok: true, text })
    } catch (error) {
      reply(response, 200, { ok: false, error: error.message })
    }
  }

  const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
  // Il file è nostro se porta il nostro token.
  const isOwn = (file) => readJson(file)?.token === token

  function write(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    writeFileAtomic(file, JSON.stringify({ port: server.address().port, token, pid, mode, startedAt }), { mode: 0o600 })
    try { fs.chmodSync(file, 0o600) } catch { /* su Windows vale la sicurezza della cartella dell'utente */ }
  }

  // I file di istanze uscite senza toglierli (chiusura forzata, errore).
  function removeDeadInstances() {
    let names = []
    try { names = fs.readdirSync(instancesDirectory) } catch { return }
    for (const name of names) {
      const owner = /^(\d+)\.json$/.exec(name)
      if (owner && Number(owner[1]) !== pid && !isAlive(Number(owner[1]))) { try { fs.rmSync(path.join(instancesDirectory, name), { force: true }) } catch { /* l'ha tolto un'altra istanza */ } }
    }
  }

  // Il nostro file si riscrive se manca o non è più il nostro; `mcp-bridge.json` solo se manca, è illeggibile o è di un processo chiuso: a un'istanza viva non si toglie.
  function republish() {
    if (!server?.listening) return
    try {
      if (!isOwn(instanceFile)) write(instanceFile)
      if (!isAlive(readJson(bridgeFile)?.pid)) write(bridgeFile)
      removeDeadInstances()
    } catch (error) { console.error('Ponte MCP: file non riscritto:', error.message) }
  }

  function start() {
    return new Promise((resolve) => {
      server = http.createServer((request, response) => { onRequest(request, response).catch((error) => { try { reply(response, 500, { ok: false, error: error.message }) } catch { /* connessione chiusa */ } }) })
      server.on('error', (error) => { console.error('Ponte MCP non avviato:', error.message); resolve(false) })
      server.listen(0, '127.0.0.1', () => {
        watcher = setInterval(republish, republishEveryMs)
        watcher.unref?.()
        try {
          write(instanceFile)
          // L'ultima istanza avviata prende il file comune, come nelle versioni precedenti.
          write(bridgeFile)
          removeDeadInstances()
          resolve(true)
        } catch (error) {
          console.error('Ponte MCP: file non scritto:', error.message)
          resolve(false)
        }
      })
    })
  }

  function stop() {
    rejectAll('OpenWriter is closing')
    clearInterval(watcher)
    watcher = null
    try { server?.close() } catch { /* già chiuso */ }
    server = null
    // Si tolgono solo i file ancora nostri (un'altra istanza dell'app potrebbe aver riscritto quello comune).
    for (const file of [instanceFile, bridgeFile]) { try { if (isOwn(file)) fs.rmSync(file, { force: true }) } catch { /* niente da togliere */ } }
  }

  return { start, stop, answer, rejectAll, bridgeFile, instanceFile }
}

module.exports = { createMcpBridge, ALLOWED, BROWSING }
