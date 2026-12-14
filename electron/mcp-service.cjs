/**
 * Il client MCP visto dall'assistente: unisce archivio dei server (mcp-servers-store.cjs) e client (mcp-client.cjs).
 * Decide quali strumenti il modello vede (server in uso, fidati, con credenziali, e solo quelli accesi dall'utente), come si chiamano,
 * quando serve chiedere conferma prima di una chiamata e quanto può essere lungo un risultato.
 */
// Fino a questo numero di strumenti accesi un servizio si offre per intero; oltre, l'assistente li elenca a richiesta (due strumenti: elenca e chiama).
const MAX_TOOLS_PER_SERVER = 30
const DEFAULT_EAGER_TOOLS = 15
const MAX_LISTED_TOOLS = 200
const MAX_RESULT_CHARS = 20000
const MAX_DESCRIPTION_CHARS = 1000
const MAX_SCHEMA_CHARS = 6000
const MAX_NAME_CHARS = 64

const slugOf = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'server'
const safePart = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, '_')

/** Il nome con cui il modello vede lo strumento di un server: `servizio__strumento`, al più 64 caratteri. */
function toolName(slug, tool) {
  return `${slug}__${safePart(tool)}`.slice(0, MAX_NAME_CHARS)
}

/**
 * Chiede conferma prima di una chiamata quando lo strumento non si dichiara di sola lettura (`readOnlyHint`),
 * e sempre quando il server è impostato su «chiedi ogni volta». L'indicazione la dà il server stesso: non è una garanzia.
 */
const needsConfirmation = (server, tool) => server.alwaysAsk === true || tool.readOnly !== true

function createMcpService({ store, client, confirm, oauth = null, openExternal = async () => {}, log = () => {}, eagerLimit = () => DEFAULT_EAGER_TOOLS }) {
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

  // Chiede conferma quando serve, chiama lo strumento e accorcia il risultato.
  // Non si chiede se l'utente ha detto «consenti sempre» per questo strumento, o se «Approva per me» è acceso: la scelta «chiedi ogni volta» del servizio vale su tutto.
  async function runTool(entry, tool, args, { autoApprove = false } = {}) {
    if (needsConfirmation(entry.server, tool)) {
      const always = entry.server.alwaysAsk === true
      const remembered = !always && (store.allowedTools?.(entry.key, entry.hash) || []).includes(tool.name)
      if (!remembered && !(autoApprove && !always)) {
        const answer = await confirm({ server: entry.server.name, tool: tool.name, args, readOnly: tool.readOnly, alwaysAsk: entry.server.alwaysAsk, canRemember: !always })
        if (!answer) throw new Error('The user did not allow this call. Do not retry it; ask the user how to proceed if the task needs it.')
        if (answer === 'always' && !always) store.allowTool?.(entry.key, entry.hash, tool.name)
      }
    }
    const { text, isError } = await client.callTool(entry, tool.name, args)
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
      return `${found.name}${found.readOnly ? ' (only reads)' : ' (may change things: the user is asked first)'}\n${found.description}\nParameters (JSON schema): ${schema.length > MAX_SCHEMA_CHARS ? `${schema.slice(0, MAX_SCHEMA_CHARS)}…` : schema}`
    }
    const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
    const matching = words.length ? chosen.filter((item) => words.every((word) => `${item.name} ${item.description}`.toLowerCase().includes(word))) : chosen
    if (!matching.length) return `No tool matches "${query}". The service has ${chosen.length} tools: call the list without "query" to see them all.`
    const lines = matching.slice(0, MAX_LISTED_TOOLS).map((item) => `- ${item.name}${item.readOnly ? '' : ' (may change things)'}: ${item.description.replace(/\s+/g, ' ').slice(0, 160)}`)
    return `${matching.length} of ${chosen.length} tools:\n${lines.join('\n')}\nFor the parameters of one, call this list with "tool". To use one, call the "call_tool" of this service.`
  }

  return {
    needsConfirmation,

    /**
     * Gli strumenti da offrire al modello per il progetto: { tools: [{ name, description, inputSchema, server, readOnly }], problems: [{ server, state | error }] }.
     * Un server che non parte non blocca gli altri: finisce tra i problemi.
     */
    async tools(project) {
      const table = new Map()
      const tools = []
      const problems = []
      const slugs = new Set()
      for (const entry of store.active(project).map(prepare)) {
        const { server } = entry
        if (!server.enabledTools.length) continue
        if (entry.state !== 'ready') { problems.push({ server: server.name, state: entry.state }); continue }
        let available
        try { available = await toolsOf(entry) } catch (error) { problems.push({ server: server.name, error: error.message }); continue }
        let slug = slugOf(server.name)
        for (let n = 2; slugs.has(slug); n += 1) slug = `${slugOf(server.name).slice(0, 17)}_${n}`
        slugs.add(slug)
        const chosen = available.filter((item) => server.enabledTools.includes(item.name))
        const limit = Math.min(MAX_TOOLS_PER_SERVER, Math.max(1, Math.round(Number(eagerLimit())) || DEFAULT_EAGER_TOOLS))
        if (chosen.length > limit) {
          // Servizio grande: invece di mandare al modello tutti gli schemi a ogni messaggio, due strumenti: uno elenca (per nome o ricerca, o i parametri di uno), l'altro chiama.
          const listName = toolName(slug, 'list_tools')
          const callName = toolName(slug, 'call_tool')
          table.set(listName, { entry, meta: 'list' })
          table.set(callName, { entry, meta: 'call' })
          tools.push({
            name: listName,
            server: server.name,
            readOnly: true,
            description: `[${server.name}] This service has ${chosen.length} tools, not listed one by one. Lists them (name and short description); pass "query" to search them, or "tool" to get the full description and parameters of one. Then use ${callName}.`,
            inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Optional words to search in the names and descriptions of the tools' }, tool: { type: 'string', description: 'Optional name of one tool: returns its full description and parameters' } } },
          }, {
            name: callName,
            server: server.name,
            readOnly: false,
            description: `[${server.name}] Calls a tool of this service by its name (see ${listName}); "arguments" are the parameters of that tool.`,
            inputSchema: { type: 'object', properties: { tool: { type: 'string', description: 'The name of the tool, as given by the list' }, arguments: { type: 'object', description: 'The parameters of the tool', additionalProperties: true } }, required: ['tool'] },
          })
          continue
        }
        for (const tool of chosen) {
          let name = toolName(slug, tool.name)
          for (let n = 2; table.has(name); n += 1) name = `${toolName(slug, tool.name).slice(0, MAX_NAME_CHARS - 3)}_${n}`
          const oversized = JSON.stringify(tool.inputSchema).length > MAX_SCHEMA_CHARS
          table.set(name, { entry, tool })
          tools.push({
            name,
            server: server.name,
            readOnly: tool.readOnly,
            description: `[${server.name}] ${tool.description}`.slice(0, MAX_DESCRIPTION_CHARS),
            inputSchema: oversized ? { type: 'object', additionalProperties: true } : tool.inputSchema,
          })
        }
      }
      // Servizi del computer con strumenti accesi che questo progetto non usa: l'assistente lo sa e può dirlo all'utente, invece di sembrare che non esistano.
      for (const server of store.list(project).global) {
        if (server.effectiveTools.length && !store.active(project).some((entry) => entry.server.id === server.id)) problems.push({ server: server.name, state: 'not-used' })
      }
      tables.set(project, table)
      return { tools, problems }
    },

    /** Chiama uno strumento offerto: chiede conferma quando serve; un rifiuto è un errore leggibile dal modello. */
    async call(project, name, args, { autoApprove = false } = {}) {
      let found = tables.get(project)?.get(name)
      if (!found) { await this.tools(project); found = tables.get(project)?.get(name) }
      if (!found) throw new Error(`Tool not available: ${name}`)
      const { entry, meta } = found
      let { tool } = found
      const given = args && typeof args === 'object' ? args : {}
      if (meta === 'list') return listServiceTools(entry, await toolsOf(entry), given)
      if (meta === 'call') {
        tool = (await toolsOf(entry)).find((item) => item.name === String(given.tool ?? ''))
        if (!tool || !entry.server.enabledTools.includes(tool.name)) throw new Error(`Tool not available: ${given.tool}. Use the list tool of this service to see the ones you can call.`)
        return runTool(entry, tool, given.arguments && typeof given.arguments === 'object' ? given.arguments : {}, { autoApprove })
      }
      if (!entry.server.enabledTools.includes(tool.name)) throw new Error(`Tool not available: ${name}`)
      return runTool(entry, tool, given, { autoApprove })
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

module.exports = { createMcpService, toolName, needsConfirmation, slugOf, MAX_TOOLS_PER_SERVER, DEFAULT_EAGER_TOOLS, MAX_RESULT_CHARS }
