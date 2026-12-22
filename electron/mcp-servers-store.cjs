/**
 * Server MCP a cui l'assistente può collegarsi (il lato *client*; il server di OpenWriter è mcp-server.cjs).
 *
 * Dove sta cosa:
 *  - server globali: `mcp-servers.json` nei dati dell'app, sul computer;
 *  - server di un progetto: `<progetto>/.ow/mcp.json` ({ servers, off, on }): solo configurazione, mai credenziali. I server globali valgono in ogni
 *    progetto salvo quelli spenti (`off`); `on` riaccende in un sotto-progetto ciò che un progetto che lo contiene ha spento;
 *  - credenziali (variabili d'ambiente e intestazioni): cifrate con safeStorage in `mcp-secrets.json`, legate all'id del server, sul computer;
 *  - fiducia: `mcp-trust.json`, fuori dal progetto: per ogni server di un progetto l'impronta di ciò che l'utente ha confermato.
 *
 * Un server definito da un progetto è codice (un comando che gira con i permessi dell'utente) e può arrivare con un progetto copiato o clonato:
 * non parte finché l'utente non lo conferma, e se comando, argomenti, indirizzo o nomi delle credenziali cambiano si chiede di nuovo.
 */
const fs = require('node:fs')
const path = require('node:path')
const nodeCrypto = require('node:crypto')
const { writeFileAtomic } = require('./atomic-write.cjs')

const TYPES = ['stdio', 'http']
const MAX_SERVERS = 50
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const HEADER_NAME = /^[A-Za-z0-9-]+$/

const plain = (value, limit) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, limit)
const names = (value, pattern) => [...new Set((Array.isArray(value) ? value : []).map((item) => plain(item, 100)).filter((item) => pattern.test(item)))].slice(0, 30)

/** Indirizzo http(s) valido, oppure ''. */
function cleanUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim())
    return /^https?:$/.test(url.protocol) ? url.toString() : ''
  } catch { return '' }
}

/** Una configurazione pulita (senza credenziali), oppure null se non è un server utilizzabile. */
function cleanServer(input) {
  if (!input || typeof input !== 'object') return null
  const type = TYPES.includes(input.type) ? input.type : null
  const name = plain(input.name, 60)
  if (!type || !name) return null
  const server = {
    id: /^[a-z0-9-]{6,40}$/.test(String(input.id || '')) ? String(input.id) : nodeCrypto.randomUUID(),
    name,
    type,
    command: type === 'stdio' ? plain(input.command, 500) : '',
    args: type === 'stdio' ? (Array.isArray(input.args) ? input.args : []).map((item) => String(item ?? '').replace(/\u0000/g, '').slice(0, 1000)).slice(0, 50) : [],
    url: type === 'http' ? cleanUrl(input.url) : '',
    envNames: type === 'stdio' ? names(input.envNames, ENV_NAME) : [],
    headerNames: type === 'http' ? names(input.headerNames, HEADER_NAME) : [],
    // Accesso con OAuth (solo HTTP): l'ID del client e gli ambiti stanno nella configurazione; segreto e token, cifrati, sul computer.
    auth: type === 'http' && input.auth === 'oauth' ? 'oauth' : 'none',
    clientId: type === 'http' && input.auth === 'oauth' ? plain(input.clientId, 300) : '',
    scopes: type === 'http' && input.auth === 'oauth' ? [...new Set((Array.isArray(input.scopes) ? input.scopes : []).map((item) => plain(item, 300)).filter(Boolean))].slice(0, 20) : [],
    // "Chiedi ogni volta": con il server impostato così anche gli strumenti che si dichiarano di sola lettura chiedono conferma.
    alwaysAsk: input.alwaysAsk === true,
    // Gli strumenti che l'utente ha acceso: all'inizio nessuno.
    enabledTools: [...new Set((Array.isArray(input.enabledTools) ? input.enabledTools : []).map((item) => plain(item, 128)).filter(Boolean))].slice(0, 200),
  }
  if (type === 'stdio' && !server.command) return null
  if (type === 'http' && !server.url) return null
  return server
}

/** Impronta di ciò che fa partire il server: se cambia, la conferma data non vale più. */
function launchHash(server) {
  return nodeCrypto.createHash('sha256').update(JSON.stringify([server.type, server.command, server.args, server.url, server.envNames, server.headerNames, server.auth, server.clientId, server.scopes])).digest('hex')
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

/**
 * `directory`: dove stanno i file sul computer (i dati dell'app). `secrets`: { available(), encrypt(text) → base64, decrypt(base64) → text }.
 * `getChain(project)`: le cartelle dei progetti che valgono per `project`, dalla più esterna alla più vicina (il progetto stesso per ultimo).
 */
function createMcpServersStore({ directory, secrets, getChain = (project) => [project] }) {
  const globalFile = path.join(directory, 'mcp-servers.json')
  const secretsFile = path.join(directory, 'mcp-secrets.json')
  const trustFile = path.join(directory, 'mcp-trust.json')
  // Gli strumenti che l'utente ha scelto di consentire sempre: { chiave del server: { hash, tools } }. Solo sul computer, mai nel progetto (un file di progetto potrebbe
  // portarsi dietro consensi non dati dall'utente); se cambia ciò che fa partire il server, il consenso decade.
  const allowedFile = path.join(directory, 'mcp-allowed.json')
  const projectFile = (project) => path.join(project, '.ow', 'mcp.json')
  // Ultimo esito del collegamento a ciascun server: { ok, at, error?, tools: [{ name, description, readOnly }] }. Sul computer, mai nel progetto:
  // serve a mostrare nelle impostazioni gli strumenti già letti e se il server risponde, senza riavviarlo a ogni apertura.
  const statusFile = path.join(directory, 'mcp-status.json')
  const readStatus = (id) => {
    const value = readJson(statusFile, {})[id]
    if (!value || typeof value !== 'object') return null
    const tools = (Array.isArray(value.tools) ? value.tools : []).slice(0, 500).map((tool) => ({ name: plain(tool?.name, 128), description: plain(tool?.description, 300), readOnly: tool?.readOnly === true })).filter((tool) => tool.name)
    return { ok: value.ok === true, at: Number(value.at) || 0, ...(value.error ? { error: plain(value.error, 500) } : {}), tools }
  }

  const readServers = (file) => {
    const data = readJson(file, {})
    return (Array.isArray(data.servers) ? data.servers : []).map(cleanServer).filter(Boolean).slice(0, MAX_SERVERS)
  }
  const readIds = (project, key) => {
    const data = readJson(projectFile(project), {})
    return [...new Set((Array.isArray(data[key]) ? data[key] : []).map((item) => String(item)))].slice(0, MAX_SERVERS)
  }
  // Gli strumenti che il progetto sceglie per un server del computer, al posto della selezione generale: { idServer: [nome] }.
  const readTools = (project) => {
    const data = readJson(projectFile(project), {})
    const result = {}
    for (const [id, list] of Object.entries(data.tools && typeof data.tools === 'object' && !Array.isArray(data.tools) ? data.tools : {}).slice(0, MAX_SERVERS)) {
      if (Array.isArray(list)) result[id] = [...new Set(list.map((item) => plain(item, 128)).filter(Boolean))].slice(0, 200)
    }
    return result
  }
  // La scelta del progetto più vicino vince su quella dei progetti che lo contengono.
  const toolsFor = (project) => Object.assign({}, ...getChain(project).map(readTools))
  const writeProject = (project, patch) => {
    const next = { servers: readServers(projectFile(project)), off: readIds(project, 'off'), on: readIds(project, 'on'), tools: readTools(project), ...patch }
    if (!Object.keys(next.tools).length) delete next.tools
    if (!next.on.length) delete next.on
    fs.mkdirSync(path.dirname(projectFile(project)), { recursive: true })
    writeFileAtomic(projectFile(project), `${JSON.stringify(next, null, 2)}\n`)
  }

  // Credenziali: un blob cifrato per server ({ env: {NOME: valore}, headers: {...} }).
  const readSecrets = (id) => {
    const all = readJson(secretsFile, {})
    if (!all[id] || !secrets.available()) return { env: {}, headers: {}, oauth: {} }
    try {
      const value = JSON.parse(secrets.decrypt(all[id]))
      const object = (item) => (item && typeof item === 'object' ? item : {})
      return { env: object(value.env), headers: object(value.headers), oauth: object(value.oauth) }
    } catch { return { env: {}, headers: {}, oauth: {} } }
  }
  function writeSecrets(id, value) {
    if (!secrets.available()) throw new Error('Secure credential storage is not available on this system')
    fs.mkdirSync(directory, { recursive: true })
    const all = readJson(secretsFile, {})
    all[id] = secrets.encrypt(JSON.stringify(value))
    writeFileAtomic(secretsFile, JSON.stringify(all), { mode: 0o600 })
  }
  function dropSecrets(id) {
    const all = readJson(secretsFile, {})
    if (!(id in all)) return
    delete all[id]
    writeFileAtomic(secretsFile, JSON.stringify(all), { mode: 0o600 })
  }
  const missingCredentials = (server) => {
    const saved = readSecrets(server.id)
    return server.envNames.some((name) => !(name in saved.env)) || server.headerNames.some((name) => !(name in saved.headers)) || (server.auth === 'oauth' && !saved.oauth.refreshToken && !saved.oauth.accessToken)
  }

  const trustKey = (origin, id) => `${path.resolve(origin)}|${id}`
  const isTrusted = (origin, server) => readJson(trustFile, {})[trustKey(origin, server.id)] === launchHash(server)

  /** I server di un progetto (e dei progetti che lo contengono): sul nome uguale vince il più vicino. */
  function projectServers(project) {
    const found = new Map()
    for (const origin of getChain(project)) {
      for (const server of readServers(projectFile(origin))) found.set(server.name.toLowerCase(), { ...server, origin, inherited: path.resolve(origin) !== path.resolve(project) })
    }
    return [...found.values()]
  }
  // I server globali spenti per una catena di progetti: la scelta del più vicino vince.
  const offIn = (chain) => {
    const off = new Set()
    for (const origin of chain) {
      for (const id of readIds(origin, 'off')) off.add(id)
      for (const id of readIds(origin, 'on')) off.delete(id)
    }
    return off
  }
  const usedGlobalIds = (project) => {
    const off = offIn(getChain(project))
    return readServers(globalFile).map((server) => server.id).filter((id) => !off.has(id))
  }

  const allowedOf = (key, hash) => {
    const saved = readJson(allowedFile, {})[key]
    return saved && saved.hash === hash && Array.isArray(saved.tools) ? saved.tools.map((item) => plain(item, 128)).filter(Boolean).slice(0, 500) : []
  }
  const withState = (server, origin) => ({
    ...server,
    allowedTools: allowedOf(`${origin ? 'p' : 'g'}:${server.id}`, launchHash(server)),
    scope: origin ? 'project' : 'global',
    ...(origin ? { origin, trusted: isTrusted(origin, server) } : { trusted: true }),
    missingCredentials: missingCredentials(server),
    status: readStatus(server.id),
    ...(server.auth === 'oauth' ? { signedIn: Boolean(readSecrets(server.id).oauth.refreshToken || readSecrets(server.id).oauth.accessToken), hasClientSecret: Boolean(readSecrets(server.id).oauth.clientSecret) } : {}),
  })

  const toEntry = (server, origin) => {
    const state = origin && !isTrusted(origin, server) ? 'untrusted' : missingCredentials(server) ? 'missing-credentials' : 'ready'
    const saved = state === 'ready' ? readSecrets(server.id) : { env: {}, headers: {}, oauth: {} }
    return { server, origin, state, key: `${origin ? 'p' : 'g'}:${server.id}`, hash: launchHash(server), env: saved.env, headers: saved.headers }
  }

  return {
    cleanServer,
    launchHash,

    /** Per le impostazioni: i server globali, quelli del progetto (anche ereditati) e quali globali il progetto usa. */
    list(project = null) {
      return {
        global: readServers(globalFile).map((server) => {
          const own = project ? toolsFor(project)[server.id] : undefined
          // `enabledTools`: la selezione generale; `projectTools`: quella del progetto (null se non ne ha una); `effectiveTools`: quella che vale.
          return { ...withState(server, null), projectTools: own || null, effectiveTools: own || server.enabledTools }
        }),
        project: project ? projectServers(project).map((server) => ({ ...withState(server, server.origin), inherited: server.inherited })) : [],
        use: project ? usedGlobalIds(project) : [],
        secureStorage: secrets.available(),
      }
    },

    /**
     * Salva un server. `credentials`: { env: {NOME: valore | null}, headers: {...} }: un valore lo imposta, null lo toglie, ciò che manca resta com'è.
     * I nomi delle credenziali del server sono quelli presenti dopo l'aggiornamento. Un server di progetto modificato perde la fiducia (l'impronta cambia).
     */
    save({ project = null, server: input, credentials = {} }) {
      const file = project ? projectFile(project) : globalFile
      const servers = readServers(file)
      const existing = servers.find((item) => item.id === input?.id)
      const merged = { ...(existing || {}), ...(input || {}) }
      const saved = cleanServer({ ...merged, id: existing?.id || input?.id })
      if (!saved) throw new Error('Invalid server: give a name and a command or an address')
      if (!existing && servers.length >= MAX_SERVERS) throw new Error('Too many servers')
      if (servers.some((item) => item.id !== saved.id && item.name.toLowerCase() === saved.name.toLowerCase())) throw new Error('A server with this name already exists')

      const current = readSecrets(saved.id)
      const patch = (target, changes, allowed) => {
        for (const [name, value] of Object.entries(changes && typeof changes === 'object' ? changes : {})) {
          if (!allowed.includes(name)) continue
          if (value === null) delete target[name]
          else if (typeof value === 'string' && value !== '') target[name] = value.slice(0, 8000)
        }
        for (const name of Object.keys(target)) if (!allowed.includes(name)) delete target[name]
      }
      // Anche con la lista dei nomi data dal chiamante, valgono i nomi delle credenziali impostate o già presenti.
      const envNames = [...new Set([...saved.envNames, ...Object.entries(credentials.env || {}).filter(([, value]) => typeof value === 'string' && value !== '').map(([name]) => name)])].filter((name) => ENV_NAME.test(name))
      const headerNames = [...new Set([...saved.headerNames, ...Object.entries(credentials.headers || {}).filter(([, value]) => typeof value === 'string' && value !== '').map(([name]) => name)])].filter((name) => HEADER_NAME.test(name))
      const final = { ...saved, envNames: saved.type === 'stdio' ? envNames : [], headerNames: saved.type === 'http' ? headerNames : [] }
      const next = { env: { ...current.env }, headers: { ...current.headers }, oauth: { ...current.oauth } }
      // Con un altro client OAuth, o senza OAuth, i token di prima non valgono più.
      if (final.auth !== 'oauth') next.oauth = {}
      else if (existing && existing.clientId !== final.clientId) next.oauth = { clientSecret: next.oauth.clientSecret }
      if (final.auth === 'oauth' && typeof credentials.oauth?.clientSecret === 'string' && credentials.oauth.clientSecret !== '') next.oauth.clientSecret = credentials.oauth.clientSecret.slice(0, 500)
      patch(next.env, credentials.env, final.envNames)
      patch(next.headers, credentials.headers, final.headerNames)
      if (Object.keys(next.env).length || Object.keys(next.headers).length || Object.keys(next.oauth).length || existing) writeSecrets(final.id, next)

      const list = existing ? servers.map((item) => (item.id === final.id ? final : item)) : [...servers, final]
      if (project) writeProject(project, { servers: list })
      else {
        fs.mkdirSync(directory, { recursive: true })
        writeFileAtomic(globalFile, `${JSON.stringify({ servers: list }, null, 2)}\n`)
      }
      return withState(final, project)
    },

    remove({ project = null, id }) {
      const file = project ? projectFile(project) : globalFile
      const servers = readServers(file)
      if (!servers.some((item) => item.id === id)) return false
      const list = servers.filter((item) => item.id !== id)
      if (project) writeProject(project, { servers: list })
      else writeFileAtomic(globalFile, `${JSON.stringify({ servers: list }, null, 2)}\n`)
      dropSecrets(id)
      const statuses = readJson(statusFile, {})
      if (id in statuses) { delete statuses[id]; writeFileAtomic(statusFile, JSON.stringify(statuses)) }
      return true
    },

    /**
     * Registra l'esito di un collegamento. Se fallisce si tengono gli strumenti già noti (il server può essere solo spento per un momento).
     * `tools` (se dato) sostituisce l'elenco; `error` indica che il server non ha risposto.
     */
    setStatus(id, { tools, error = '' } = {}) {
      const all = readJson(statusFile, {})
      const previous = readStatus(id)
      all[id] = { ok: !error, at: Date.now(), ...(error ? { error: String(error) } : {}), tools: Array.isArray(tools) ? tools : previous?.tools || [] }
      fs.mkdirSync(directory, { recursive: true })
      writeFileAtomic(statusFile, JSON.stringify(all))
      return readStatus(id)
    },

    /** Gli strumenti di un server che l'utente consente sempre (valgono finché il server non cambia). */
    allowedTools(key, hash) { return allowedOf(key, hash) },

    /** «Consenti sempre» per uno strumento. */
    allowTool(key, hash, tool) {
      const all = readJson(allowedFile, {})
      const tools = new Set(allowedOf(key, hash))
      tools.add(plain(tool, 128))
      all[key] = { hash, tools: [...tools] }
      fs.mkdirSync(directory, { recursive: true })
      writeFileAtomic(allowedFile, JSON.stringify(all))
      return true
    },

    /** Toglie il consenso permanente a uno strumento (o, senza nome, a tutti quelli del server). */
    revokeTool(project, id, tool = null) {
      const entry = this.resolve(project, id)
      if (!entry) throw new Error('Server not found')
      const all = readJson(allowedFile, {})
      const remaining = tool ? allowedOf(entry.key, entry.hash).filter((name) => name !== tool) : []
      if (remaining.length) all[entry.key] = { hash: entry.hash, tools: remaining }
      else delete all[entry.key]
      writeFileAtomic(allowedFile, JSON.stringify(all))
      return true
    },

    /** Segreto del client e token OAuth di un server (solo per il processo principale). */
    getOauth(id) { return readSecrets(id).oauth },

    /** Aggiorna i token OAuth di un server (`null` toglie l'accesso, ma tiene il segreto del client). */
    setOauth(id, patch) {
      const current = readSecrets(id)
      const oauth = patch === null ? { clientSecret: current.oauth.clientSecret } : { ...current.oauth, ...patch }
      writeSecrets(id, { ...current, oauth })
    },

    /** Gli strumenti di un server del computer scelti dal progetto; `null` toglie la scelta e torna a valere quella generale. */
    setProjectTools(project, id, names) {
      if (!readServers(globalFile).some((server) => server.id === id)) throw new Error('Server not found')
      const tools = readTools(project)
      if (names === null) delete tools[id]
      else tools[id] = [...new Set((Array.isArray(names) ? names : []).map((item) => plain(item, 128)).filter(Boolean))].slice(0, 200)
      writeProject(project, { tools })
      return true
    },

    /** Quali server globali usa il progetto: si ricordano quelli tolti, così uno aggiunto poi al computer vale da subito anche qui. */
    setUse(project, ids) {
      const known = readServers(globalFile).map((server) => server.id)
      const wanted = new Set((Array.isArray(ids) ? ids : []).map(String))
      const inherited = offIn(getChain(project).filter((origin) => path.resolve(origin) !== path.resolve(project)))
      writeProject(project, { off: known.filter((id) => !wanted.has(id)), on: known.filter((id) => wanted.has(id) && inherited.has(id)) })
    },

    /** L'utente ha visto comando o indirizzo per intero e conferma: vale finché l'impronta non cambia. */
    trust(project, id) {
      const server = projectServers(project).find((item) => item.id === id)
      if (!server) throw new Error('Server not found')
      const all = readJson(trustFile, {})
      all[trustKey(server.origin, server.id)] = launchHash(server)
      fs.mkdirSync(directory, { recursive: true })
      writeFileAtomic(trustFile, JSON.stringify(all))
      return true
    },

    /**
     * I server in uso per il progetto, pronti per avviarsi (con le credenziali) o con il motivo per cui non lo sono:
     * state = 'ready' | 'untrusted' | 'missing-credentials'.
     */
    active(project) {
      const used = new Set(usedGlobalIds(project))
      return [
        ...readServers(globalFile).filter((server) => used.has(server.id)).map((server) => toEntry({ ...server, enabledTools: toolsFor(project)[server.id] || server.enabledTools }, null)),
        ...projectServers(project).map((server) => toEntry(server, server.origin)),
      ]
    },

    /** Un server per id, usato o no dal progetto (per provarlo dalle impostazioni, anche senza un progetto aperto). */
    resolve(project, id) {
      const own = project ? projectServers(project).find((server) => server.id === id) : null
      if (own) return toEntry(own, own.origin)
      const global = readServers(globalFile).find((server) => server.id === id)
      return global ? toEntry(global, null) : null
    },
  }
}

module.exports = { createMcpServersStore, cleanServer, launchHash }
