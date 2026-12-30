/**
 * Il client MCP visto dall'assistente: unisce archivio dei server (mcp-servers-store.cjs) e client (mcp-client.cjs).
 * Decide che cosa il modello vede (per ogni server in uso, fidato e con credenziali, due strumenti: elenca e chiama, sui soli strumenti accesi dall'utente),
 * quando chiedere il permesso di usare un server e quanto può essere lungo un risultato.
 */
const MAX_LISTED_TOOLS = 200
const MAX_RESULT_CHARS = 20000
const MAX_SCHEMA_CHARS = 6000
const MAX_NAME_CHARS = 64

// Errori di un collegamento che non c'è (applicazione chiusa, server spento): non sono risposte dello strumento.
const OFFLINE = /fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EPIPE|not connected|connection closed/i

const slugOf = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'server'
const safePart = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, '_')

/** Il nome con cui il modello vede lo strumento di un server: `servizio__strumento`, al più 64 caratteri. */
function toolName(slug, tool) {
  return `${slug}__${safePart(tool)}`.slice(0, MAX_NAME_CHARS)
}

function createMcpService({ store, client, confirm, oauth = null, openExternal = async () => {}, log = () => {} }) {
  // I permessi «per questa sessione»: progetto + conversazione + server, finché l'app resta aperta.
  const granted = new Set()
  const grantKey = (project, session, entry) => `${project}|${session}|${entry.key}|${entry.hash}`
  // Rinnovi del token in corso, per server: due richieste insieme ne aspettano uno solo.
  const refreshing = new Map()

  // Un server con OAuth riceve il token a ogni richiesta (rinnovato se sta per scadere). Se il rinnovo è rifiutato l'accesso è scaduto o revocato.
  async function accessToken(entry) {
    const { server } = entry
    const saved = store.getOauth(server.id)
    if (saved.accessToken && Number(saved.expiresAt) > Date.now() + 60000) return saved.accessToken
    if (!saved.refreshToken) throw new Error('Sign in to this service again')
    if (!refreshing.has(server.id)) {
      refreshing.set(server.id, oauth.refresh({ serverUrl: server.url, clientId: server.clientId, clientSecret: saved.clientSecret, refreshToken: saved.refreshToken })
        .then((tokens) => { store.setOauth(server.id, tokens); return tokens.accessToken })
        .catch((error) => {
          if (error.code === 'invalid_grant') { store.setOauth(server.id, null); throw new Error('The sign-in of this service expired or was revoked: sign in again') }
          throw error
        })
        .finally(() => refreshing.delete(server.id)))
    }
    return refreshing.get(server.id)
  }
  const prepare = (entry) => (entry.server.auth === 'oauth' && oauth ? { ...entry, getHeaders: async () => ({ Authorization: `Bearer ${await accessToken(entry)}` }) } : entry)

  // Tabella degli strumenti offerti l'ultima volta, per progetto: nome visto dal modello → { entry, tool }.
  const tables = new Map()
  // Strumenti elencati per collegamento (si rileggono se il server cambia configurazione).
  const listed = new Map()

  async function toolsOf(entry) {
    const cached = listed.get(entry.key)
    if (cached && cached.hash === entry.hash && Date.now() - cached.at < 5 * 60 * 1000) return cached.tools
    let tools
    try {
      tools = await client.listTools(entry)
    } catch (error) {
      // Ogni collegamento lascia il suo esito: le impostazioni mostrano se il server risponde.
      store.setStatus?.(entry.server.id, { error: error.message || 'The server could not be reached' })
      throw error
    }
    listed.set(entry.key, { hash: entry.hash, at: Date.now(), tools })
    store.setStatus?.(entry.server.id, { tools: tools.map((tool) => ({ name: tool.name, description: tool.description.slice(0, 300), readOnly: tool.readOnly })) })
    return tools
  }

  // Quello che legge il modello quando il servizio non risponde: di solito è un programma che l'utente non ha aperto.
  const unavailable = (entry, error) => new Error(`The service "${entry.server.name}" is not available right now (${error.message}). If it is an application on this computer, it is probably not open: tell the user to open it (or to check it in the project settings, Services) and then ask again. Do not retry on your own and do not work around it.`)
  const reach = (entry) => toolsOf(entry).catch((error) => { throw unavailable(entry, error) })

  // Chiede il permesso di usare il server (se non l'ha già), chiama lo strumento e accorcia il risultato.
  // Non si chiede con «sempre», con «questa sessione» già dato o con «Approva per me»; il servizio impostato su «chiedi ogni volta» chiede sempre; «mai» blocca tutto.
  async function authorize(entry, tool, args, { project, autoApprove, session }) {
    const permission = store.permission(project, entry.key, entry.hash)
    const denied = 'The user turned this service off for this project. Do not retry; tell the user it can be turned on again in the project settings, Services.'
    if (permission === 'never') throw new Error(denied)
    const everyTime = entry.server.alwaysAsk === true
    if (!everyTime && (autoApprove || permission === 'always' || granted.has(grantKey(project, session, entry)))) return
    const answer = await confirm({ server: entry.server.name, tool: tool.name, args, everyTime })
    if (answer === 'never') {
      store.setPermission(project, entry.key, entry.hash, 'never')
      throw new Error(denied)
    }
    if (!answer) throw new Error('The user did not allow this call. Do not retry it; ask the user how to proceed if the task needs it.')
    if (everyTime) return
    if (answer === 'session') granted.add(grantKey(project, session, entry))
    if (answer === 'always') store.setPermission(project, entry.key, entry.hash, 'always')
  }

  async function runTool(entry, tool, args, options) {
    await authorize(entry, tool, args, options)
    const { text, isError } = await client.callTool(entry, tool.name, args).catch((error) => {
      if (!OFFLINE.test(error.message)) throw error
      // L'elenco in memoria non vale più: alla prossima richiesta il servizio si interroga di nuovo.
      listed.delete(entry.key)
      store.setStatus?.(entry.server.id, { error: error.message })
      throw unavailable(entry, error)
    })
    const clipped = text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n[…result cut at ${MAX_RESULT_CHARS} characters]` : text
    if (isError) throw new Error(clipped || 'The tool reported an error')
    return clipped || '(no output)'
  }

  // L'elenco a richiesta degli strumenti accesi di un servizio: tutti (nome e riga di descrizione), quelli che corrispondono a una ricerca, o i parametri di uno.
  function listServiceTools(entry, available, { query, tool: wanted } = {}) {
    const chosen = available.filter((item) => entry.server.enabledTools.includes(item.name))
    if (wanted !== undefined && wanted !== null && wanted !== '') {
      const found = chosen.find((item) => item.name === String(wanted))
      if (!found) throw new Error(`No tool named "${wanted}" in this service: call the list without "tool" to see them.`)
      const schema = JSON.stringify(found.inputSchema)
      return `${found.name}${found.readOnly ? ' (only reads)' : ' (may change things)'}\n${found.description}\nParameters (JSON schema): ${schema.length > MAX_SCHEMA_CHARS ? `${schema.slice(0, MAX_SCHEMA_CHARS)}…` : schema}`
    }
    const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
    const matching = words.length ? chosen.filter((item) => words.every((word) => `${item.name} ${item.description}`.toLowerCase().includes(word))) : chosen
    if (!matching.length) return `No tool matches "${query}". The service has ${chosen.length} tools: call the list without "query" to see them all.`
    const lines = matching.slice(0, MAX_LISTED_TOOLS).map((item) => `- ${item.name}${item.readOnly ? '' : ' (may change things)'}: ${item.description.replace(/\s+/g, ' ').slice(0, 160)}`)
    return `${matching.length} of ${chosen.length} tools:\n${lines.join('\n')}\nFor the parameters of one, call this list with "tool". To use one, call the "call_tool" of this service.`
  }

  return {
    /**
     * Gli strumenti da offrire al modello per il progetto: { tools: [{ name, description, inputSchema, server, readOnly }], problems: [{ server, state }] }.
     * Ogni servizio è un nome («servizio__») con due strumenti: elenca e chiama. I suoi strumenti entrano nel contesto solo quando il modello li chiede.
     * Qui non si collega nessun server: un programma chiuso non è un problema finché il modello non lo usa, e allora la chiamata glielo dice.
     */
    async tools(project) {
      const table = new Map()
      const tools = []
      const problems = []
      const slugs = new Set()
      for (const entry of store.active(project).map(prepare)) {
        const { server } = entry
        if (!server.enabledTools.length) continue
        if (store.permission(project, entry.key, entry.hash) === 'never') { problems.push({ server: server.name, state: 'denied' }); continue }
        if (entry.state !== 'ready') { problems.push({ server: server.name, state: entry.state }); continue }
        let slug = slugOf(server.name)
        for (let n = 2; slugs.has(slug); n += 1) slug = `${slugOf(server.name).slice(0, 17)}_${n}`
        slugs.add(slug)
        const listName = toolName(slug, 'list_tools')
        const callName = toolName(slug, 'call_tool')
        table.set(listName, { entry, meta: 'list' })
        table.set(callName, { entry, meta: 'call' })
        tools.push({
          name: listName,
          server: server.name,
          readOnly: true,
          description: `[${server.name}] Lists the tools of this service; pass "query" to search them, or "tool" to get the description and parameters of one. Then use ${callName}.`,
          inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Words to search in the tools' }, tool: { type: 'string', description: 'Name of one tool, for its parameters' } } },
        }, {
          name: callName,
          server: server.name,
          readOnly: false,
          description: `[${server.name}] Calls a tool of this service by name (see ${listName}).`,
          inputSchema: { type: 'object', properties: { tool: { type: 'string', description: 'Name of the tool' }, arguments: { type: 'object', description: 'Its parameters', additionalProperties: true } }, required: ['tool'] },
        })
      }
      // Servizi del computer con strumenti accesi che questo progetto non usa: l'assistente lo sa e può dirlo all'utente, invece di sembrare che non esistano.
      for (const server of store.list(project).global) {
        if (server.effectiveTools.length && !store.active(project).some((entry) => entry.server.id === server.id)) problems.push({ server: server.name, state: 'not-used' })
      }
      tables.set(project, table)
      return { tools, problems }
    },

    /** Elenca o chiama gli strumenti di un servizio; `session` è la conversazione, per il permesso «questa sessione». Un rifiuto è un errore leggibile dal modello. */
    async call(project, name, args, { autoApprove = false, session = '' } = {}) {
      let found = tables.get(project)?.get(name)
      if (!found) { await this.tools(project); found = tables.get(project)?.get(name) }
      if (!found) throw new Error(`Tool not available: ${name}`)
      const { entry, meta } = found
      const given = args && typeof args === 'object' ? args : {}
      if (meta === 'list') return listServiceTools(entry, await reach(entry), given)
      const tool = (await reach(entry)).find((item) => item.name === String(given.tool ?? ''))
      // La selezione si rilegge a ogni chiamata: uno strumento spento nel frattempo non si chiama.
      const current = store.active(project).find((item) => item.key === entry.key)
      if (!tool || !current?.server.enabledTools.includes(tool.name)) throw new Error(`Tool not available: ${given.tool}. Use the list tool of this service to see the ones you can call.`)
      return runTool({ ...entry, server: current.server }, tool, given.arguments && typeof given.arguments === 'object' ? given.arguments : {}, { project, autoApprove, session })
    },

    /** Il permesso scelto dalle impostazioni ('ask' | 'always' | 'never'): toglie anche quello dato per la sessione. */
    setPermission(project, id, value) {
      const entry = store.resolve(project, id)
      if (!entry) throw new Error('Server not found')
      if (!project) throw new Error('No project open')
      for (const key of granted) if (key.startsWith(`${project}|`) && key.includes(`|${entry.key}|`)) granted.delete(key)
      return store.setPermission(project, entry.key, entry.hash, value)
    },

    /** Prova un server e ne elenca gli strumenti, per le impostazioni. Un server di progetto non confermato non si avvia. */
    async test(project, id) {
      const entry = store.resolve(project, id) && prepare(store.resolve(project, id))
      if (!entry) throw new Error('Server not found')
      if (entry.state === 'untrusted') throw new Error('This server comes from the project and has not been confirmed yet')
      if (entry.state === 'missing-credentials') throw new Error(entry.server.auth === 'oauth' ? 'Sign in to this service first' : 'The credentials of this server are missing on this computer')
      listed.delete(entry.key)
      const tools = await toolsOf(entry)
      log(`mcp: provato ${entry.key}, ${tools.length} strumenti`)
      return tools.map((tool) => ({ name: tool.name, description: tool.description.slice(0, 300), readOnly: tool.readOnly }))
    },

    /**
     * Controlla se un server risponde, senza mai lanciare un errore: l'esito (con l'elenco degli strumenti) si salva e si restituisce.
     * Un server non confermato o senza credenziali non si avvia: non è «spento», aspetta l'utente.
     */
    async check(project, id) {
      const entry = store.resolve(project, id)
      if (!entry || entry.state !== 'ready') return false
      try { await this.test(project, id) } catch { /* l'esito è già registrato da toolsOf */ }
      return true
    },

    /** Accesso OAuth: apre il browser e salva i token (cifrati) a consenso dato. */
    async signIn(project, id) {
      const entry = store.resolve(project, id)
      if (!entry || entry.server.auth !== 'oauth') throw new Error('This service does not use OAuth')
      if (entry.state === 'untrusted') throw new Error('This server comes from the project and has not been confirmed yet')
      const { server } = entry
      const saved = store.getOauth(server.id)
      const tokens = await oauth.authorize({ serverUrl: server.url, clientId: server.clientId, clientSecret: saved.clientSecret, scopes: server.scopes, openExternal })
      store.setOauth(server.id, tokens)
      listed.delete(entry.key)
      await client.close(entry.key)
      log(`mcp: accesso eseguito ${entry.key}`)
      return true
    },

    async signOut(project, id) {
      const entry = store.resolve(project, id)
      if (!entry) throw new Error('Server not found')
      store.setOauth(id, null)
      listed.delete(entry.key)
      await client.close(entry.key)
      return true
    },

    forget(key) { listed.delete(key); return client.close(key) },
    closeAll: () => client.closeAll(),
  }
}

module.exports = { createMcpService, toolName, slugOf, MAX_RESULT_CHARS }
