const { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, net, protocol, safeStorage, screen, session, shell, webContents } = require('electron')
const { pathToFileURL } = require('node:url')
const { Worker } = require('node:worker_threads')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const { isUtf8 } = require('node:buffer')
const path = require('node:path')
// mammoth (lettura dei .docx) si carica alla prima apertura di un documento Word: da solo costa mezzo secondo all'avvio.
let mammothModule = null
const mammoth = () => (mammothModule ||= require('mammoth'))
const { createApplicationMenu } = require('./menu.cjs')
const { createAiProviders } = require('./ai-providers.cjs')
const { createProjectFile } = require('./project-file.cjs')
const { createWindowContext } = require('./window-context.cjs')
const { createEventBus } = require('./event-bus.cjs')
const { createChatRuns } = require('./chat-runs.cjs')
const { createDocumentOwners } = require('./document-owners.cjs')
const { AsyncLocalStorage } = require('node:async_hooks')
const { createMcpServersStore } = require('./mcp-servers-store.cjs')
const { createPasswordStore, originOf, parseCapture, fillScript, CAPTURE_SCRIPT } = require('./browser-passwords.cjs')
const { createBrowserAuth } = require('./browser-auth.cjs')
const { createMcpClient } = require('./mcp-client.cjs')
const { createMcpService, slugOf } = require('./mcp-service.cjs')
const mcpOauth = require('./mcp-oauth.cjs')
const { cleanTemperature } = require('./temperature.cjs')
const { createProjectsStore } = require('./projects.cjs')
const { execFile } = require('node:child_process')
const { createSystemIntegration } = require('./system-integration.cjs')
const { createMcpBridge } = require('./mcp-bridge.cjs')
const { createDuplicateCheck } = require('./dropped-duplicates.cjs')
const { createMcpHttp } = require('./mcp-http.cjs')
const { formatSearch } = require('./project-search.cjs')
const { isSameOrInside, samePath, pathKey } = require('./path-compare.cjs')
const { fetchLatestRelease } = require('./updates.cjs')
const { createProjectTools } = require('./project-tools.cjs')
const projectIcon = require('./project-icon.cjs')
const { createProjectCache, ICON_SIDE } = require('./project-cache.cjs')
const { planImageMove, applyImageMove } = require('./document-images.cjs')
const { findImages, rewriteImageDestinations } = require('./markdown-images.cjs')
const { writeFileAtomic } = require('./atomic-write.cjs')
const { createSessionsStore } = require('./sessions-store.cjs')
const { createSessionsWarning } = require('./sessions-warning.cjs')
const { saveMarkdown, saveText, preserveReload } = require('./document-save.cjs')
const { readJsonFile } = require('./json-file.cjs')
const { createFontsStore } = require('./fonts.cjs')
const { parsePdf, MARKER } = require('./pdf-import.cjs')
const textFiles = require('./text-file.cjs')
const { createDialogFolders } = require('./dialog-folders.cjs')
const unicodeText = require('./unicode-text.cjs')
const { isTempFile } = require('./temp-files.cjs')
const { webFolderOf } = require('./web-references.cjs')
const projectPack = require('./project-pack.cjs')
const { embedImages } = require('./markdown-embed.cjs')
const { createDocumentExporter } = require('./export-documents.cjs')
const { withMathMl, withMathImages, inlineBody, blockBody } = require('./math-render.cjs')
const { extractImages } = require('./markdown-extract.cjs')
const fileClipboard = require('./file-clipboard.cjs')
const { checkedPaths, writeLinksTo } = require('./project-links.cjs')
const { createSkillsStore, skillFromMarkdown, MAX_SKILL_CHARS } = require('./skills-store.cjs')
const { createKnowledgeService, formatKnowledgeResults } = require('./knowledge-service.cjs')
const { createSemanticPack } = require('./semantic-pack.cjs')
const { createGpuContext } = require('./gpu-context.cjs')
const { outsideFolders: outsideFoldersOf } = require('./shared-knowledge.cjs')
const { createWorkspacesStore } = require('./workspaces-store.cjs')
const { STOPWORDS, createStatsReader } = require('./knowledge-index.cjs')
const { affinityEdges, uniformEdges, collectVectors, parentProjects } = require('./project-graph.cjs')
const { createCombinedMemory, globalMemoryDirectory } = require('./global-memory.cjs')
const { createFolderMarksStore, excludedIn, activeExclusions, isExcluded, searchLabel, labelledIn, nothingLabelled, describeMarks, markFolder, LABELS } = require('./folder-marks.cjs')
const { mergeLayout } = require('./layout-merge.cjs')
const { mergeSearches, cleanTerms, markTerms } = require('./search-merge.cjs')
// Un carattere UTF-8 occupa al massimo 4 byte: oltre, il file supera di sicuro il limite delle skill.
const MAX_SKILL_FILE_BYTES = MAX_SKILL_CHARS * 4
const images = require('./images.cjs')
const { captureElement, withTimeout } = require('./page-capture.cjs')
const { t, setLocale, getLocale } = require('./i18n.cjs')
const { owDir, configure: configureOwLocation, setExternal, isExternal, relocate: relocateOwData, ensureGitignore } = require('./ow-location.cjs')
configureOwLocation(app.getPath('userData'))

const isDevelopment = !app.isPackaged
// Ogni evento verso le finestre passa da qui (event-bus.cjs): dice a chi è diretto.
const events = createEventBus({ samePath })
// Chi lavora a quale conversazione, e cosa si vede mentre lo fa (chat-runs.cjs): le finestre sullo stesso progetto vedono lo stesso lavoro.
const chatRuns = createChatRuns({ events })
// Quale finestra sta modificando quale documento (document-owners.cjs): una alla volta; le altre lo vedono in sola lettura.
const documentOwners = createDocumentOwners({ events })

// Errori e avvisi del processo principale (anche quelli che Electron stampa per un comando IPC fallito): oltre che nel terminale, arrivano alla finestra come
// notifiche (canale `app:notice`, vedi src/lib/toasts.js). Un errore di un comando diventa "motivo" + comando nel dettaglio.
const NOTICE_IGNORED = [/^\(node:\d+\)/, /ExperimentalWarning|DeprecationWarning/, /Electron Security Warning/i, /Autofill\./, /Request Autofill/]
let forwarding = false
function forwardNotice(level, args) {
  if (forwarding || !events.count()) return
  forwarding = true
  try {
    const lines = require('node:util').format(...args).split('\n').map((line) => line.trim()).filter(Boolean)
    if (!lines.length || NOTICE_IGNORED.some((pattern) => pattern.test(lines[0]))) return
    const handler = /^Error occurred in handler for '([^']+)':\s*(?:Error:\s*)?(.*)$/.exec(lines[0])
    // Le chiamate ai servizi MCP hanno un loro canale (impostazioni > Strumenti): il modello sbaglia e si corregge, non è un guasto da mostrare di default.
    if (handler?.[1] === 'mcp:call-tool') return
    const message = (handler ? handler[2] || lines[0] : lines[0]).slice(0, 300)
    const detail = [handler ? `(${handler[1]})` : '', ...lines.slice(1, 7)].filter(Boolean).join('\n')
    events.broadcast('app:notice', { level, message, detail })
  } catch { /* le notifiche non devono mai far fallire il resto */ } finally { forwarding = false }
}
for (const [method, level] of [['error', 'error'], ['warn', 'warning']]) {
  const original = console[method].bind(console)
  console[method] = (...args) => { original(...args); forwardNotice(level, args) }
}
// Solo osservare (non cambia il comportamento di Electron davanti a un errore non gestito).
process.on('uncaughtExceptionMonitor', (error) => { forwardNotice('error', [error?.message || String(error)]) })
// Le immagini dei documenti (percorsi relativi al documento) si mostrano tramite ow-file://: solo file immagine, in sola lettura.
protocol.registerSchemesAsPrivileged([{ scheme: 'ow-file', privileges: { standard: true, secure: true } }])
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']

// L'app è un solo processo: le finestre sono viste dello stesso nucleo (vedi docs/design/core-and-windows.md). Ponte e server HTTP degli agenti MCP li serve lui.
// Nome, icona e opzioni dei progetti, copiati qui: l'elenco e la Home non leggono i loro dischi (vedi project-cache.cjs).
// Le letture arrivano da un altro thread e spesso a gruppi: l'interfaccia e l'elenco dei testi da vettorizzare si aggiornano una volta.
let projectCacheTimer = null
const projectCacheChanged = () => {
  clearTimeout(projectCacheTimer)
  projectCacheTimer = setTimeout(() => { notifyWorkspaces(); configureSemantic() }, 300)
}
const projectCache = createProjectCache({
  directory: () => app.getPath('userData'),
  resize: (buffer) => {
    const image = nativeImage.createFromBuffer(buffer)
    const { width, height } = image.getSize()
    if (!width || Math.max(width, height) <= ICON_SIDE) return buffer
    return image.resize({ ...(width >= height ? { width: ICON_SIDE } : { height: ICON_SIDE }), quality: 'best' }).toPNG()
  },
  onChange: projectCacheChanged,
})
const projectsStore = createProjectsStore({ filePath: () => path.join(app.getPath('userData'), 'projects.json'), describe: (directory) => projectCache.entry(directory) })
// Gli spazi di lavoro (workspace): un filtro sull'elenco dei progetti e sulla conoscenza che l'assistente e gli agenti raggiungono (workspaces-store.cjs).
const workspacesStore = createWorkspacesStore({ directory: () => app.getPath('userData') })
// I segni sulle cartelle (riferimento, escluse dalla ricerca) del progetto della finestra che chiede.
const folderMarks = createFolderMarksStore({ getProjectPath: () => windowContext.project })
// Progetto "main": una cartella con la sua `.ow` nei dati dell'app. Quando nessun progetto è aperto fa da progetto (chat, note, memoria,
// contesto, skill) e tiene sempre cronologia e note dei documenti sparsi, cioè fuori dal progetto aperto.
const mainDirectory = () => path.join(app.getPath('userData'), 'main')
// Il progetto aperto e gli archivi che ne dipendono stanno nel contesto della finestra (window-context.cjs): ogni finestra ha il suo.
// Il codice dei gestori continua a scrivere `windowContext.project`, `chatStore`…: quei nomi risolvono sul contesto della finestra che ha fatto la richiesta
// (i gestori IPC girano dentro `ambient`, vedi più sotto), altrimenti su quello della finestra in primo piano. Prima che esista una finestra c'è quello di avvio.
const makeContext = () => createWindowContext({ mainDirectory, readDocument: (filePath) => readDocument(filePath) })
const ambient = new AsyncLocalStorage()
let lastEntry = { window: null, context: makeContext() }
const currentEntry = () => ambient.getStore() || events.focused() || lastEntry
const currentWindow = () => currentEntry().window || undefined
const windowContext = new Proxy({}, {
  get: (_target, key) => currentEntry().context[key],
  set: (_target, key, value) => { currentEntry().context[key] = value; return true },
})
const viaContext = (name) => new Proxy({}, {
  get: (_target, key) => {
    const store = currentEntry().context[name]
    const value = store[key]
    return typeof value === 'function' ? value.bind(store) : value
  },
})
const historyFor = (agent) => windowContext.historyFor(agent)
const [projectFile, chatStore, memoryStore, _browserHistory, _agentBrowserHistory, notesStore, bookmarksStore, linksStore, referencesStore, webStore, projectTools] = ['projectFile', 'chatStore', 'memoryStore', 'browserHistory', 'agentBrowserHistory', 'notesStore', 'bookmarksStore', 'linksStore', 'referencesStore', 'webStore', 'projectTools'].map(viaContext)
// Ogni gestore IPC gira nel contesto della finestra che lo ha chiamato (anche dopo un await): è così che `windowContext` e gli archivi sono quelli giusti.
// Le pagine incorporate (le schede del browser) contano come la finestra che le ospita; chi non è di nessuna finestra usa quella in primo piano.
const entryOfSender = (sender) => events.windowFor(sender) || events.windowFor(sender?.hostWebContents)
for (const method of ['handle', 'on']) {
  const original = ipcMain[method].bind(ipcMain)
  ipcMain[method] = (channel, listener) => original(channel, (event, ...args) => {
    const entry = entryOfSender(event.sender)
    return entry ? ambient.run(entry, () => listener(event, ...args)) : listener(event, ...args)
  })
}

const skillsStore = createSkillsStore({ getGlobalDirectory: () => path.join(app.getPath('userData'), 'skills') })
const aiRequests = new Map()
const BROWSER_PARTITION = 'persist:openwriter-browser'
// Isolamento web: le schede di lavoro degli agenti (assistente interno e agenti MCP) possono usare questa sessione invece di quella dell'utente.
// Senza "persist:" vive solo in memoria: parte vuota (niente cookie, accessi né dati dei siti dell'utente) e si svuota alla chiusura dell'app.
// Le password salvate non si propongono né si compilano qui.
const AGENT_PARTITION = 'openwriter-agent'
const BROWSER_PARTITIONS = new Set([BROWSER_PARTITION, AGENT_PARTITION])
const aiProviders = createAiProviders({
  app,
  safeStorage,
  getWorkingDirectory: () => windowContext.project || undefined,
  getProjectTemperature: () => projectFile.getTemperature(),
  getProjectModel: () => projectFile.getModelChoice(),
  })

const markdownFilter = {
  name: 'Markdown',
  extensions: ['md', 'markdown', 'mdown'],
}

// Una funzione, non una costante: il nome si traduce nella lingua corrente anche dopo un cambio di lingua.
const supportedDocumentsFilter = () => ({
  name: t('All supported files'),
  extensions: ['md', 'markdown', 'mdown', 'docx', 'pdf'],
})

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

function textToHtml(text) {
  return text
    .trim()
    .split(/\n\s*\n/)
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replaceAll('\n', '<br>')}</p>`)
    .join('')
}

const documentExtensions = ['.md', '.markdown', '.mdown', '.docx', '.pdf']
// Quel che l'albero dei file mostra: i documenti e le immagini (che si aprono in una scheda di visualizzazione).
const listedExtensions = [...documentExtensions, ...IMAGE_EXTENSIONS]
// Un PDF locale si può vedere in una scheda del browser (il lettore PDF di Chromium); nessun altro file locale.
const PDF_FILE_URL = /^file:\/\/\/[^?#]*\.pdf(?:#.*)?$/i
const hiddenDirectories = new Set(['node_modules', 'dist', 'out'])
// File di testo aperti nel lettore testuale fuori dal progetto: solo quelli che l'utente ha scelto con la finestra di apertura (o che erano nella sessione).
const userTextPaths = new Set()

// I pacchetti della ricerca per significato (semantic-pack.cjs): non sono nell'installer, si scaricano quando l'utente lo chiede (Impostazioni → Modelli locali) e
// vivono nei dati dell'app. Ce n'è uno per dispositivo: 'cpu' (modello a 8 bit, WebAssembly in un thread di Node, circa 150 MB) e 'gpu' (modello fp16 su WebGPU
// in una finestra nascosta, circa 280 MB). I vettori di ciascuno stanno a parte nell'indice, quindi passare dall'uno all'altro calcola solo ciò che manca.
function packageRoot(name) {
  let directory = path.dirname(require.resolve(name))
  while (!(fsSync.existsSync(path.join(directory, 'package.json')) && JSON.parse(fsSync.readFileSync(path.join(directory, 'package.json'), 'utf8')).name === name)) {
    const parent = path.dirname(directory)
    if (parent === directory) throw new Error(`Package ${name} not found`)
    directory = parent
  }
  return directory
}
const semanticDirectory = path.join(app.getPath('userData'), 'semantic')
const semanticFetch = (url, init) => net.fetch(url, init)
const semanticPacks = {
  cpu: createSemanticPack({ directory: semanticDirectory, kind: 'cpu', fetchImpl: semanticFetch, commonSource: packageRoot('onnxruntime-common') }),
  gpu: createSemanticPack({ directory: semanticDirectory, kind: 'gpu', fetchImpl: semanticFetch }),
}
// Il contesto WebGPU (gpu-context.cjs): una finestra nascosta che nasce alla prima richiesta. Il tokenizzatore lo serve dai file dell'app.
const gpuContext = createGpuContext({
  BrowserWindow,
  ipcMain,
  packDirectory: () => semanticPacks.gpu.directory,
  power: () => wantedPower(),
  tokenizersFile: () => path.join(__dirname, '..', 'node_modules', '@huggingface', 'tokenizers', 'dist', 'tokenizers.mjs'),
})
// Ultima descrizione della scheda video (probe) e ultimo guasto della GPU in questa sessione: con un guasto si ripiega sulla CPU finché l'utente non riprova.
let gpuInfo = null
let gpuFailure = null

// Indice di ricerca per rilevanza (knowledge-index.cjs): derivato dai file, in un thread a parte. Un errore qui non deve mai impedire di lavorare.
const knowledge = createKnowledgeService({
  file: path.join(app.getPath('userData'), 'knowledge.db'),
  hiddenDirectories: [...hiddenDirectories],
  createWorker: (workerData) => new Worker(path.join(__dirname, 'knowledge-worker.cjs'), { workerData }),
  gpuEmbed: (texts, kind) => gpuContext.embed(texts, kind),
  gpuRelease: () => gpuContext.release(),
  onSemanticError: (event) => {
    console.error(`Ricerca per significato (${event.device}):`, event.error)
    // La scheda video non risponde o non regge il modello: si torna alla CPU (i suoi vettori sono già nell'indice) e l'interfaccia dice perché.
    if (event.device === 'gpu') { gpuFailure = event.error; configureSemantic() }
  },
})
// L'indice è attivo per il progetto aperto salvo che le sue impostazioni lo spengano (options.searchIndex); la ricerca per significato solo se il
// modello è installato e abilitato in Impostazioni → Modelli locali. Il progetto non sceglie: se non vuole entrarci spegne l'indice.
// Modelli locali (Impostazioni): l'utente può spegnere il modello per tutti i progetti, anche se installato, e scegliere il dispositivo.
const EMBEDDINGS_PREFERENCE = 'openwriter.localModels.embeddings'
const DEVICE_PREFERENCE = 'openwriter.localModels.device'
const semanticAllowed = () => loadPreferences()[EMBEDDINGS_PREFERENCE] !== 'off'
const wantedDevice = () => (loadPreferences()[DEVICE_PREFERENCE] === 'gpu' ? 'gpu' : 'cpu')
// Quale scheda video usare per la GPU, nei portatili con due schede: 'auto' (decide il sistema), 'high-performance' (la dedicata), 'low-power' (l'integrata).
const POWER_PREFERENCE = 'openwriter.localModels.gpuPower'
const GPU_POWERS = ['auto', 'high-performance', 'low-power']
const wantedPower = () => (GPU_POWERS.includes(loadPreferences()[POWER_PREFERENCE]) ? loadPreferences()[POWER_PREFERENCE] : 'auto')
// Il dispositivo che calcola davvero: la GPU se scelta, installata e senza guasti; altrimenti la CPU se il suo modello c'è; altrimenti nessuno.
function activeDevice() {
  if (wantedDevice() === 'gpu' && semanticPacks.gpu.ready && !gpuFailure) return 'gpu'
  return semanticPacks.cpu.ready ? 'cpu' : null
}
// La ricerca per significato non dipende dal progetto aperto: ogni progetto con l'indice acceso ha i suoi vettori e la ricerca li usa tutti. `semanticAvailable`:
// c'è un modello installato e abilitato, quindi ogni ricerca può essere per parole e per significato.
const semanticAvailable = () => Boolean(semanticAllowed() && activeDevice())
// I testi da vettorizzare: il progetto aperto, le sue cartelle di riferimento, le pagine web salvate e gli altri progetti che condividono la conoscenza (con l'indice acceso).
// Anche tutti gli altri progetti dell'elenco con l'indice acceso, aperti o no, condividano o no: la ricerca della Home è dell'utente e li cerca tutti.
const semanticTargets = () => {
  if (!semanticAvailable()) return []
  // I progetti di tutte le finestre aperte (ognuna con le sue cartelle di riferimento), poi quelli dell'elenco con l'indice acceso.
  const open = []
  for (const entry of events.list()) {
    ambient.run(entry, () => { if (windowContext.project && windowContext.knowledgeOn) open.push(windowContext.project, ...outsideFolders().map((item) => item.path)) })
  }
  const seen = new Set()
  return [...open, ...indexedProjects()].filter((item) => { const key = knowledge.key(item); if (seen.has(key)) return false; seen.add(key); return true })
}
// `purge`: identificativi dei modelli di cui buttare i vettori (si è tolto il loro pacchetto).
// L'ultimo elenco di progetti configurato per i vettori: se ne cambia uno (un progetto aggiunto, che condivide da poco…) si riconfigura.
let semanticSignature = ''
function configureSemantic({ purge = [] } = {}) {
  if (!knowledge.available) return Promise.resolve(false)
  const projects = semanticTargets()
  semanticSignature = projects.map((item) => knowledge.key(item)).sort().join('|')
  const device = projects.length ? activeDevice() : null
  return knowledge.semanticConfigure({ device, model: device ? semanticPacks[device].id : '', directory: device === 'cpu' ? semanticPacks.cpu.directory : null, projects, purge })
    .catch((error) => { console.error('Ricerca per significato non configurata:', error.message); return false })
}
// I progetti dell'elenco (esistenti) con l'indice di ricerca acceso, aperti o no.
function indexedProjects() {
  try {
    return projectsStore.list().filter((item) => !item.missing && item.path && projectCache.entry(item.path).searchIndex).map((item) => item.path)
  } catch { return [] }
}
// Riallinea l'indice di questi progetti ai loro file, senza aprirli: legge solo i file nuovi o cambiati. Non più spesso di `every` ms per progetto, salvo `force`.
// → quanti se ne sono avviati.
// Nei primi secondi dopo l'avvio i riallineamenti in secondo piano (non chiesti dall'utente) aspettano: altrimenti tutti i progetti dell'elenco si scansionano
// insieme al progetto aperto, e il disco e l'indice restano occupati proprio mentre l'app si apre. Partono da soli allo scadere dell'attesa.
const BACKGROUND_SYNC_DELAY = 45000
const backgroundSyncFrom = Date.now() + BACKGROUND_SYNC_DELAY
const deferredSyncs = new Map() // chiave → { directory, every }
let deferredSyncTimer = null
function deferSyncs(directories, every) {
  for (const directory of directories) {
    const key = knowledge.key(directory)
    const known = deferredSyncs.get(key)
    deferredSyncs.set(key, { directory, every: known ? Math.min(known.every, every) : every })
  }
  if (deferredSyncTimer || !deferredSyncs.size) return
  deferredSyncTimer = setTimeout(() => {
    deferredSyncTimer = null
    const waiting = [...deferredSyncs.values()]
    deferredSyncs.clear()
    for (const { directory, every: interval } of waiting) syncProjects([directory], { every: interval })
  }, Math.max(0, backgroundSyncFrom - Date.now()))
  deferredSyncTimer.unref?.()
}
function syncProjects(directories, { force = false, every = 600000 } = {}) {
  if (!knowledge.available) return 0
  if (!force && Date.now() < backgroundSyncFrom) { deferSyncs(directories, every); return 0 }
  let started = 0
  for (const directory of directories) {
    const key = knowledge.key(directory)
    if (!force && Date.now() - (sharedSynced.get(key) || 0) < every) continue
    sharedSynced.set(key, Date.now())
    started += 1
    knowledge.sync(directory).catch((error) => console.error('Indice di ricerca non aggiornato:', error.message))
  }
  return started
}
function startKnowledge() {
  if (!windowContext.project) return
  try { windowContext.knowledgeOn = projectFile.searchIndexEnabled() } catch { windowContext.knowledgeOn = true }
  if (!windowContext.knowledgeOn) { configureSemantic(); return }
  knowledge.sync(windowContext.project).catch((error) => console.error('Indice di ricerca non aggiornato:', error.message))
  // Le cartelle di riferimento del progetto (collegate dall'utente, quindi con il suo consenso) si indicizzano a parte: una sola volta anche se più progetti le usano.
  for (const reference of referenceFolders()) knowledge.sync(reference.path).catch((error) => console.error('Indice di ricerca non aggiornato:', error.message))
  // Gli altri progetti che condividono la loro conoscenza: si riallineano all'apertura (non più spesso di ogni due minuti), senza sorvegliarli.
  // Quali sono lo dice la cache; all'avvio aspettano (syncProjects), per non svegliare tutti i dischi mentre l'app si apre.
  syncProjects(outsideFolders().filter((item) => item.project || (item.web && item.name !== 'web')).map((item) => item.path), { every: 120000 })
  // Tutti gli altri progetti dell'elenco, anche mai aperti in questa sessione: si aggiornano in secondo piano (non più spesso di ogni dieci minuti).
  syncProjects(indexedProjects().filter((directory) => !samePath(directory, windowContext.project)))
  watchReferences()
  configureSemantic()
}
const sharedSynced = new Map()
// Tutto ciò che sta fuori dal progetto e si cerca insieme ad esso (`@sigla/…`, sempre in sola lettura): le cartelle di riferimento, le pagine web salvate (`@web`), gli altri progetti che
// condividono la loro conoscenza (vedi shared-knowledge.cjs; chi ha spento l'indice o la condivisione non c'è) e le loro pagine web (`@nome-web`).
// `granted`: progetti concessi a chi chiede (quelli che un agente ha aperto da sé), visibili anche fuori dallo spazio di lavoro attivo.
// Questa è la versione per indicizzare: opzioni e pagine web degli altri progetti vengono dalla cache. Per cercare e leggere c'è `outsideNow`.
const outsideFolders = () => {
  try {
    const current = windowContext.project
    if (!current) return []
    return outsideFoldersOf({
      current, references: referencesStore.list(), projects: workspacesStore.visibleProjects(projectsStore.list(), {}),
      isShared: (directory) => projectCache.entry(directory).shared,
      webFolderOf: (directory) => (samePath(directory, current) ? webFolderOf(directory) : projectCache.entry(directory).web ? path.join(owDir(directory), 'web') : null),
    })
  } catch { return [] }
}
// Quel che c'è adesso nei progetti indicati (opzioni, pagine web, segni), letto in un altro thread: → Map per percorso. Uno illeggibile non si indicizza né si condivide.
const lookAt = async (directories) => new Map(await Promise.all(directories.map(async (directory) => [pathKey(directory), await projectCache.look(directory).catch(() => ({ searchIndex: false, shared: false, web: false, marks: [] }))])))
// Come `outsideFolders`, con la condivisione controllata sul disco senza bloccare il processo. `base`: il progetto da cui si guarda (senza, tutti quelli che condividono);
// `everything`: tutti i progetti con l'indice acceso, anche quelli che non condividono. → { outside, seen }.
async function outsideNow({ base = windowContext.project, references = null, everything = false, granted = [], workspace } = {}) {
  try {
    const linked = references ?? (base ? referencesStore.list() : [])
    const projects = workspacesStore.visibleProjects(projectsStore.list(), { granted, workspace })
    const seen = await lookAt([...(base ? [base] : []), ...projects.filter((item) => !item.missing).map((item) => item.path)])
    const of = (directory) => seen.get(pathKey(directory))
    return {
      seen,
      outside: outsideFoldersOf({
        current: base, references: linked, projects,
        isShared: (directory) => Boolean(everything ? of(directory)?.searchIndex : of(directory)?.shared),
        webFolderOf: (directory) => (of(directory)?.web ? path.join(owDir(directory), 'web') : null),
      }),
    }
  } catch { return { outside: [], seen: new Map() } }
}
// Le cartelle di riferimento collegate e le pagine web salvate del progetto (`.ow/web`, automatica: `@web`).
const referenceFolders = () => {
  try {
    if (!windowContext.project) return []
    const list = referencesStore.list().filter((item) => !item.missing)
    const web = webFolderOf(windowContext.project)
    return web && !list.some((item) => item.name.toLowerCase() === 'web') ? [...list, { name: 'web', path: web, web: true }] : list
  } catch { return [] }
}
// Chi cambia una cartella di riferimento (di solito un altro programma) la tiene aggiornata nell'indice, come per il progetto.
function stopReferenceWatch() {
  for (const watcher of windowContext.referenceWatchers) { try { watcher.close() } catch { /* già chiuso */ } }
  windowContext.referenceWatchers = []
}
function watchReferences() {
  stopReferenceWatch()
  if (!windowContext.knowledgeOn) return
  const references = windowContext.referenceWatchers
  for (const reference of referenceFolders()) {
    try {
      const watcher = fsSync.watch(reference.path, { recursive: true }, (_event, name) => {
        const parts = name ? String(name).split(/[\\/]/) : []
        if (parts.some((part) => CLIPBOARD_IGNORED.has(part))) return
        knowledge.changed(reference.path, name ? [parts.join('/')] : null)
      })
      watcher.on('error', () => { try { watcher.close() } catch { /* già chiuso */ } })
      references.push(watcher)
    } catch { /* senza sorveglianza resta la scansione all'apertura del progetto */ }
  }
}

async function readDocument(filePath, { preserve = false } = {}) {
  const extension = path.extname(filePath).toLowerCase()
  const buffer = await fs.readFile(filePath)

  if (extension === '.docx') {
    const document = await mammoth().convertToHtml({ buffer }, {
      styleMap: [
        "p[style-name='Title'] => h1:fresh",
        "p[style-name='Subtitle'] => h2:fresh",
        ...Array.from({ length: 7 }, (_, index) => `p[style-name='Heading ${index + 1}'] => h${index + 1}:fresh`),
      ],
    })
    return { filePath, content: document.value, contentType: 'html', format: 'docx' }
  }

  if (extension === '.pdf') {
    const { text, images } = await parsePdf(buffer)
    // Ogni immagine torna dove stava nella pagina, incorporata (data:): al salvataggio diventa un file in images/ (vedi externalizeImages).
    let html = textToHtml(text)
    images.forEach((image, index) => {
      html = html.replace(`<p>${MARKER(index)}</p>`, `<img src="data:${image.mime};base64,${image.data.toString('base64')}" alt="">`)
    })
    return { filePath, content: html.replace(/\u0001IMG\d+\u0001/g, ''), contentType: 'html', format: 'pdf' }
  }

  if (preserve && !isUtf8(buffer)) return { backupFailed: true }
  return { filePath, content: buffer.toString('utf8'), contentType: 'markdown', format: 'markdown' }
}

// Il percorso di un file di testo che il lettore testuale può aprire o salvare: nel progetto, scelto dall'utente con una finestra, o già nella sessione.
function resolveTextPath(target) {
  const resolved = path.resolve(String(target || ''))
  if ([...userTextPaths].some((known) => samePath(known, resolved))) return resolved
  if ((loadSession()?.texts || []).some((saved) => samePath(path.resolve(String(saved.path || '')), resolved))) return resolved
  return resolveInProject(target)
}

// Lettura per il lettore testuale, con messaggi tradotti per i due rifiuti attesi (binario, troppo grande).
async function readTextForTab(target) {
  try {
    return await textFiles.readTextFile(target)
  } catch (error) {
    if (error.code === 'NOT_TEXT') throw new Error(t('This file does not look like text (it is binary or damaged).'))
    if (error.code === 'TEXT_TOO_LARGE') throw new Error(t('This file is too large to open here (the limit is {limit} MB).', { limit: textFiles.TEXT_LIMIT / 1048576 }))
    throw error
  }
}

// Le finestre "Sfoglia" ripartono dall'ultima cartella usata in quel progetto (dialog-folders.cjs).
const dialogFolders = createDialogFolders({ file: path.join(app.getPath('userData'), 'dialog-folders.json') })
// `kind` separa le cartelle per genere di scelta: le immagini non portano dove stavi aprendo i documenti.
async function openDialog({ kind = '', ...options }) {
  // Una cartella proposta apposta (quella di un documento, per esempio) vale più di quella ricordata; la sola radice del progetto no.
  const asked = options.defaultPath && !samePath(options.defaultPath, windowContext.project || '') ? options.defaultPath : null
  const result = await dialog.showOpenDialog(currentWindow(), { ...options, defaultPath: asked || dialogFolders.folderFor(windowContext.project, options.defaultPath || windowContext.project || undefined, kind) })
  if (!result.canceled && result.filePaths[0]) dialogFolders.remember(windowContext.project, result.filePaths[0], kind)
  return result
}
// Salva con nome: se il file ha già un percorso si parte da lì, altrimenti dall'ultima cartella con il nome proposto.
async function saveDialog({ kind = '', ...options }) {
  const proposed = options.defaultPath
  const hasFolder = proposed && path.isAbsolute(proposed) && fsSync.existsSync(path.dirname(proposed)) && fsSync.existsSync(proposed)
  const defaultPath = proposed && !hasFolder ? path.join(dialogFolders.folderFor(windowContext.project, path.dirname(proposed), kind), path.basename(proposed)) : proposed
  const result = await dialog.showSaveDialog(currentWindow(), { ...options, defaultPath })
  if (!result.canceled && result.filePath) dialogFolders.remember(windowContext.project, result.filePath, kind)
  return result
}

async function openDocument() {
  const result = await openDialog({
    kind: 'document',
    defaultPath: windowContext.project || undefined,
    properties: ['openFile'],
    filters: [supportedDocumentsFilter(), markdownFilter, { name: 'Word', extensions: ['docx'] }, { name: 'PDF', extensions: ['pdf'] }, { name: t('All files'), extensions: ['*'] }],
  })

  if (result.canceled) return null
  const chosen = result.filePaths[0]
  // Un file che non è un documento si apre nel lettore testuale: la scelta dell'utente lo rende apribile (e salvabile) anche fuori dal progetto.
  if (!documentExtensions.includes(path.extname(chosen).toLowerCase()) && !IMAGE_EXTENSIONS.includes(path.extname(chosen).toLowerCase())) {
    const text = await readTextForTab(chosen)
    userTextPaths.add(path.resolve(chosen))
    return { ...text, format: 'text' }
  }
  return readDocument(chosen)
}

let sessionsStore
const sessionsWarning = createSessionsWarning({
  dialog,
  shell,
  t,
  dismiss: (copy) => sessionsStore.dismiss(copy),
  pendingCopy: () => sessionsStore.pendingCopy(),
  log: logCrash,
  whenReady: () => app.whenReady(),
  currentWindow,
})
const warnAboutSessions = sessionsWarning.warn
sessionsStore = createSessionsStore({ file: path.join(app.getPath('userData'), 'sessions.json'), onProblem: warnAboutSessions })

// Una sessione (schede aperte, bozze, vista laterale) per ogni progetto; senza progetto usa la chiave '__none__'.
// La sessione è per finestra: la prima su un progetto usa il percorso, le altre sullo stesso progetto aggiungono il numero della loro posizione.
const sessionKey = () => (windowContext.project || '__none__') + (windowContext.slot ? `#${windowContext.slot}` : '')

// Un progetto è stato spostato: la sua sessione (e i percorsi delle schede aperte in qualunque sessione) seguono la nuova posizione.
function moveSessions(from, to) {
  const root = path.resolve(from)
  const rebase = (value) => {
    if (typeof value !== 'string' || value.length > 1000 || /[\r\n]/.test(value) || !path.isAbsolute(value)) return value
    const relative = path.relative(root, value)
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative)) ? path.join(to, relative) : value
  }
  const walk = (value) => {
    if (Array.isArray(value)) return value.map(walk)
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, inner]) => [rebase(key), walk(inner)]))
    return rebase(value)
  }
  sessionsStore.update(walk)
}

// Diario degli arresti (crash.log nei dati dell'app): quando la finestra resta vuota senza nulla in console, qui si legge perché.
function logCrash(message) {
  try { fsSync.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), `${new Date().toISOString()} ${message}\n`) } catch { /* il diario non deve mai creare problemi */ }
}

app.on('child-process-gone', (_event, details) => logCrash(`processo ${details.type} terminato: ${details.reason} (codice ${details.exitCode})`))

// Segno "avvio in corso": messo quando la sessione viene letta, tolto al primo salvataggio (l'interfaccia è partita). Se alla lettura successiva c'è ancora,
// l'avvio precedente non è arrivato in fondo: si riparte senza le bozze enormi (immagini incorporate), che finiscono in recovered-drafts/ invece di andare perse.
const startupMarkerPath = () => path.join(app.getPath('userData'), 'startup-pending')
const HEAVY_DRAFT_CHARS = 2_000_000

function setAsideHeavyDrafts(session) {
  const kept = []
  for (const tab of session.tabs || []) {
    if (typeof tab.markdown === 'string' && tab.markdown.length > HEAVY_DRAFT_CHARS) {
      const directory = path.join(app.getPath('userData'), 'recovered-drafts')
      fsSync.mkdirSync(directory, { recursive: true })
      const name = String(tab.title || 'draft').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || 'draft'
      const file = path.join(directory, `${name} (${new Date().toISOString().replace(/[:.]/g, '-')}).md`)
      fsSync.writeFileSync(file, tab.markdown, 'utf8')
      logCrash(`avvio interrotto: la bozza "${tab.title}" (${tab.markdown.length} caratteri) non è stata riaperta, salvata in ${file}`)
      continue
    }
    kept.push(tab)
  }
  if (kept.length === (session.tabs || []).length) return session
  return { ...session, tabs: kept, activeId: kept.some((tab) => tab.id === session.activeId) ? session.activeId : kept[0]?.id }
}

function loadSession({ startup = false } = {}) {
  const session = sessionsStore.load(sessionKey())
  if (!startup) return session
  let interrupted = false
  // Il segno d'avvio è della prima finestra: un'altra, aperta mentre quella lavora, lo scambierebbe per un avvio interrotto.
  if (!windowContext.first) return session
  try {
    interrupted = fsSync.existsSync(startupMarkerPath())
    fsSync.writeFileSync(startupMarkerPath(), String(Date.now()))
  } catch { /* senza segno si riparte normalmente */ }
  if (!interrupted || !session) return session
  try { return setAsideHeavyDrafts(session) } catch (error) { logCrash(`bozze non messe da parte: ${error.message}`); return session }
}

function saveSession(session) {
  try { fsSync.rmSync(startupMarkerPath(), { force: true }) } catch { /* innocuo */ }
  sessionsStore.save(sessionKey(), session)
  return true
}

// Riapre un documento della sessione, anche fuori dalla cartella del progetto, ma solo se era davvero in sessione.
function readSessionDocument(filePath, options) {
  const known = (loadSession()?.tabs || []).some((tab) => tab.sourcePath === filePath)
  return readDocument(known ? path.resolve(filePath) : resolveInProject(filePath), options)
}

function workspaceFilePath() {
  return path.join(app.getPath('userData'), 'workspace.json')
}

// Il progetto che una finestra mostra all'apertura: quello indicato, oppure (la prima finestra) l'ultimo aperto. Gira nel contesto di quella finestra.
async function loadProject(requested = '') {
  // I membri temporanei (progetti aperti da un agente) non sopravvivono a un riavvio: li azzera solo la prima finestra.
  if (windowContext.first) { try { workspacesStore.clearTemporary() } catch (error) { console.error('Membri temporanei non azzerati:', error.message) } }
  try {
    if (requested && (await fs.stat(requested)).isDirectory()) windowContext.project = path.resolve(requested)
    else if (!requested && windowContext.first) {
      const { project } = JSON.parse(await fs.readFile(workspaceFilePath(), 'utf8'))
      if (project && (await fs.stat(project)).isDirectory()) windowContext.project = project
    }
  } catch {}
  windowContext.slot = freeSlot(windowContext.project)
  // Alla partenza: i riferimenti provvisori di una sessione precedente non restano (la prima finestra, che non ne ha di altre da rispettare).
  if (windowContext.first) dropProvisionalReferences()
  initializeProject()
  // Il progetto di un avvio precedente entra nell'elenco anche se è stato aperto prima che l'elenco esistesse.
  if (windowContext.project && !projectsStore.list().some((item) => samePath(item.path, windowContext.project))) projectsStore.touch(windowContext.project)
}

// La posizione di questa finestra tra quelle che mostrano lo stesso progetto: 0 la prima, poi 1, 2… (la sessione, cioè le schede aperte, è per finestra).
function freeSlot(project) {
  const taken = new Set(events.list().filter((entry) => entry.context !== windowContext && !!project && entry.context.project && samePath(entry.context.project, project)).map((entry) => entry.context.slot))
  let slot = 0
  while (taken.has(slot)) slot += 1
  return slot
}

// Prepara la cartella .ow all'apertura del progetto; un errore (es. cartella in sola lettura) non deve impedire di lavorare.
function initializeProject() {
  try { projectFile.initialize() } catch (error) { console.error('Inizializzazione .ow non riuscita:', error.message) }
  // Il progetto main esiste sempre, anche con un progetto aperto: ci vivono i documenti sparsi.
  if (windowContext.project) {
    // Il suo disco è già in moto: la cache si rilegge.
    projectCache.refresh(windowContext.project).catch((error) => console.error('Progetto non letto:', error.message))
    // Anche i sotto-progetti già esistenti ricevono il loro `.gitignore`.
    projectCache.scanOwners(windowContext.project).then((found) => found.forEach(ensureGitignore)).catch((error) => console.error('Sotto-progetti non letti:', error.message))
    try { createProjectFile({ getProjectPath: mainDirectory }).initialize() } catch (error) { console.error('Inizializzazione .ow del progetto main non riuscita:', error.message) }
  }
  startKnowledge()
}

// `join`: un progetto nuovo per l'elenco entra nello spazio di lavoro attivo (se non è «Tutti»). Chi apre da fuori lo chiede all'utente prima e passa `join: false`;
// un agente che apre un progetto non lo fa entrare: diventa un membro temporaneo (vedi mcpRequests.js).
// I riferimenti approvati in via provvisoria (vedi approveOutsidePath) escono con la chiusura del progetto: si tolgono dall'elenco e dall'indice.
// Si toglie solo se nessun'altra finestra mostra ancora quel progetto.
function dropProvisionalReferences() {
  if (!windowContext.project) return
  const shared = events.list().some((entry) => entry.context !== windowContext && entry.context.project && samePath(entry.context.project, windowContext.project))
  if (shared) return
  try {
    for (const item of referencesStore.clearProvisional()) knowledge.clear(item.path).catch(() => {})
  } catch (error) { console.error('Riferimenti provvisori non rimossi:', error.message) }
}

async function setProject(directory, { join = true } = {}) {
  const known = projectsStore.list().some((item) => samePath(item.path, directory))
  if (windowContext.project && !samePath(windowContext.project, directory)) dropProvisionalReferences()
  windowContext.project = directory
  windowContext.slot = freeSlot(directory)
  initializeProject()
  // `workspace.json` porta anche lo spazio di lavoro attivo: si scrive unendo i campi, altrimenti ogni apertura di un progetto lo cancellerebbe.
  workspacesStore.setLastProject(windowContext.project)
  projectsStore.touch(windowContext.project)
  notifyWorkspaces()
  if (join && !known) { try { if (workspacesStore.joinActive(windowContext.project)) notifyWorkspaces() } catch (error) { console.error('Spazio di lavoro non aggiornato:', error.message) } }
  applySpellcheck()
  // Le voci del menu «Progetto» si accendono quando c'è un progetto.
  buildMenu()
  return windowContext.project
}

// Le operazioni del file explorer sono limitate alla cartella del progetto corrente.
function resolveInProject(target) {
  if (!windowContext.project) throw new Error(t('No project open'))
  const resolved = path.resolve(target)
  const relative = path.relative(windowContext.project, resolved)
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(t('Path is outside the project'))
  return resolved
}

// Primo nome libero in `directory`: "file.md" → "file (1).md" → "file (2).md" …
async function uniqueDestination(directory, fileName) {
  const { name, ext } = path.parse(fileName)
  for (let index = 0; ; index += 1) {
    const candidate = path.join(directory, index === 0 ? fileName : `${name} (${index})${ext}`)
    try { await fs.access(candidate) } catch { return candidate }
  }
}

async function importFiles({ paths, targetDirectory }) {
  const directory = resolveInProject(targetDirectory)
  if (!(await fs.stat(directory)).isDirectory()) throw new Error(t('The destination is not a folder'))
  const copied = []
  const skipped = []
  const sources = Array.isArray(paths) ? paths : []
  const isDuplicate = createDuplicateCheck()
  // Il contenuto si legge solo se nel trascinamento ci sono due file con lo stesso nome.
  const named = (source) => path.basename(String(source)).toLowerCase()
  const repeated = new Set(sources.map(named).filter((name, index, all) => all.indexOf(name) !== index))
  for (const source of sources) {
    try {
      const stats = await fs.stat(source)
      // Una cartella arriva con tutto il suo contenuto (come con "incolla"), tranne .ow, .git e node_modules; mai dentro se stessa.
      if (stats.isDirectory()) {
        if (CLIPBOARD_IGNORED.has(path.basename(source)) || isSameOrInside(source, directory)) { skipped.push(source); continue }
        const destination = await uniqueDestination(directory, path.basename(source))
        await fs.cp(source, destination, { recursive: true, errorOnExist: true, filter: (item) => !CLIPBOARD_IGNORED.has(path.basename(item)) })
        copied.push(destination)
        continue
      }
      // Qualsiasi file entra nel progetto: anche un formato che l'editor non apre si può dare all'assistente (per ricavarne un Markdown).
      if (!stats.isFile()) { skipped.push(source); continue }
      if (repeated.has(named(source)) && isDuplicate(named(source), await fs.readFile(source))) continue
      const destination = await uniqueDestination(directory, path.basename(source))
      await fs.copyFile(source, destination, fsSync.constants.COPYFILE_EXCL)
      copied.push(destination)
    } catch {
      skipped.push(source)
    }
  }
  return { copied, skipped }
}

// File trascinati nell'explorer che non hanno un percorso sul disco (un'immagine presa da una pagina web o da un'altra app): arrivano come dati.
const DROP_DATA_MAX_BYTES = 100 * 1024 * 1024
const MIME_EXTENSIONS = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/avif': '.avif', 'image/bmp': '.bmp', 'application/pdf': '.pdf', 'text/plain': '.txt', 'text/markdown': '.md' }
async function importFileData({ files, targetDirectory }) {
  const directory = resolveInProject(targetDirectory)
  if (!(await fs.stat(directory)).isDirectory()) throw new Error(t('The destination is not a folder'))
  const copied = []
  const isDuplicate = createDuplicateCheck()
  let total = 0
  for (const file of Array.isArray(files) ? files : []) {
    if (typeof file?.data !== 'string') continue
    const buffer = Buffer.from(file.data, 'base64')
    total += buffer.length
    if (total > DROP_DATA_MAX_BYTES) throw new Error(t('Too much to copy at once: copy a smaller folder or fewer files'))
    // Solo il nome, senza percorso né caratteri vietati; senza estensione si ricava dal tipo del file.
    let base = path.basename(String(file.name || '').replace(/\\/g, '/')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
    if (!base || base === '.' || base === '..') base = 'image'
    if (!path.extname(base)) base += MIME_EXTENSIONS[String(file.mime || '').toLowerCase()] || ''
    if (isDuplicate(base, buffer)) continue
    const destination = await uniqueDestination(directory, base)
    await fs.writeFile(destination, buffer, { flag: 'wx' })
    copied.push(destination)
  }
  return { copied, skipped: [] }
}

// Dove cercare chi usa ancora un'immagine quando un documento si sposta: tutto il progetto e i documenti collegati (vedi document-images.cjs).
function imageScanOptions() {
  let extraDocuments = []
  try { extraDocuments = linksStore.list().map((link) => link.path) } catch { /* senza progetto: solo la cartella del documento */ }
  return { scanRoot: windowContext.project, extraDocuments }
}

async function renamePath({ path: target, newName }) {
  const source = resolveInProject(target)
  if (source === windowContext.project) throw new Error(t('The project folder cannot be renamed from here'))
  const name = String(newName || '').trim()
  if (!name || name === '.' || name === '..' || /[\\/:*?"<>|]/.test(name)) throw new Error(t('Invalid name'))
  const isDirectory = (await fs.stat(source)).isDirectory()
  // Se l'estensione viene omessa o non è supportata, si conserva quella originale.
  const finalName = isDirectory || listedExtensions.includes(path.extname(name).toLowerCase()) ? name : `${name}${path.extname(source)}`
  const destination = resolveInProject(path.join(path.dirname(source), finalName))
  if (destination === source) return source
  const caseOnlyChange = samePath(destination, source)
  if (!caseOnlyChange && fsSync.existsSync(destination)) throw new Error(t('An item with this name already exists'))
  // Gli originali (DOCX/PDF con lo stesso nome) prendono il nuovo nome insieme al documento Markdown.
  const companions = !isDirectory && path.extname(destination).toLowerCase() === '.md' ? originalsOf(source) : []
  const newStem = path.basename(destination, path.extname(destination))
  const companionTargets = companions.map((item) => path.join(path.dirname(item), `${newStem}${path.extname(item)}`))
  companionTargets.forEach((target, index) => { if (!samePath(target, companions[index]) && fsSync.existsSync(target)) throw new Error(t('An item with this name already exists')) })
  await fs.rename(source, destination)
  for (let index = 0; index < companions.length; index += 1) if (companionTargets[index] !== companions[index]) { await moveFile(companions[index], companionTargets[index]); announceMoved(companions[index], companionTargets[index]) }
  moveArtifacts(source, destination)
  return destination
}

// Le schede aperte seguono il file in TUTTE le finestre, non solo in quella che lo ha spostato: altrimenti le altre restano sul vecchio percorso (e salvando lo ricreerebbero).
// Parte prima della risposta a chi ha chiesto lo spostamento e prima dell'avviso del controllo della cartella, che così trova le schede già aggiornate.
function announceMoved(from, to) {
  events.broadcast('workspace:path-moved', { from, to })
}

// Tutto ciò che riguarda un file o una cartella (cronologia, note, memoria) lo segue quando viene rinominato o spostato,
// anche in un altro progetto (sotto-progetto o progetto padre).
function moveArtifacts(source, destination) {
  announceMoved(source, destination)
  try { relocateOwData(source, destination) } catch (error) { console.error('Dati del progetto non spostati:', error) }
  try { projectFile.moveHistory(source, destination) } catch (error) { console.error('Cronologia non spostata:', error) }
  try { notesStore.move(source, destination) } catch (error) { console.error('Note non spostate:', error) }
  try { bookmarksStore.move(source, destination) } catch (error) { console.error('Segnalibri non spostati:', error) }
  try { memoryStore.relocate(source, destination) } catch (error) { console.error('Memoria non aggiornata:', error) }
  try { folderMarks.relocate(source, destination) } catch (error) { console.error('Segni delle cartelle non spostati:', error) }
}

// Gli originali (DOCX/PDF con lo stesso nome) che l'albero mostra sotto un documento Markdown: lo seguono quando si sposta, si rinomina, si copia o si trascina.
function originalsOf(markdownPath) {
  if (path.extname(markdownPath).toLowerCase() !== '.md') return []
  const directory = path.dirname(markdownPath)
  const stem = path.basename(markdownPath, path.extname(markdownPath)).toLowerCase()
  try {
    return fsSync.readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && convertibleExtensions.includes(path.extname(entry.name).toLowerCase()) && path.basename(entry.name, path.extname(entry.name)).toLowerCase() === stem)
      .map((entry) => path.join(directory, entry.name))
  } catch { return [] }
}

async function moveFile(from, to) {
  try {
    await fs.rename(from, to)
  } catch (error) {
    if (error.code !== 'EXDEV') throw error
    await fs.copyFile(from, to, fsSync.constants.COPYFILE_EXCL)
    await fs.rm(from)
  }
}

// Spostamento col trascinamento nell'explorer: l'elemento va dentro `toDirectory` mantenendo il nome.
async function moveIntoDirectory({ from, toDirectory }) {
  const source = resolveInProject(from)
  const directory = resolveInProject(toDirectory)
  if (source === windowContext.project) throw new Error(t('The project folder cannot be renamed from here'))
  if (!(await fs.stat(directory).then((stat) => stat.isDirectory(), () => false))) throw new Error(t('The destination is not a folder'))
  if (path.dirname(source) === directory) return source
  if (directory === source || directory.startsWith(source + path.sep)) throw new Error(t('A folder cannot be moved into itself'))
  const destination = path.join(directory, path.basename(source))
  if (fsSync.existsSync(destination)) throw new Error(t('An item with this name already exists'))
  // Le immagini accanto al documento (images/) lo seguono; se nella destinazione ce n'è una diversa con lo stesso nome, lo spostamento non parte.
  const imagePlan = planImageMove(source, destination, imageScanOptions())
  // Gli originali (DOCX/PDF) vanno con il documento: si controlla prima che nella destinazione non ci siano file con lo stesso nome.
  const companions = originalsOf(source)
  const companionTargets = companions.map((item) => path.join(directory, path.basename(item)))
  if (companionTargets.some((item) => fsSync.existsSync(item))) throw new Error(t('An item with this name already exists'))
  await fs.rename(source, destination)
  for (let index = 0; index < companions.length; index += 1) { await moveFile(companions[index], companionTargets[index]); announceMoved(companions[index], companionTargets[index]) }
  moveArtifacts(source, destination)
  applyImageMove(imagePlan)
  return destination
}

// Conferma nella finestra interna dell'app (la stessa delle altre conferme), non in una finestra di sistema: la domanda va al renderer, che risponde.
const pendingQuestions = new Map()
let questionCounter = 0
function confirmInApp({ message, detail = '', confirmLabel, danger = false }) {
  if (!events.count()) return Promise.resolve(false)
  return new Promise((resolve) => {
    questionCounter += 1
    pendingQuestions.set(questionCounter, resolve)
    const asker = currentEntry().window
    const sent = asker ? events.toContents(asker.webContents, 'dialog:ask', { id: questionCounter, message, detail, confirmLabel, danger }) : events.toFocused('dialog:ask', { id: questionCounter, message, detail, confirmLabel, danger })
    if (!sent) { pendingQuestions.delete(questionCounter); resolve(false) }
  })
}
ipcMain.on('dialog:answer', (_event, id, answer) => {
  const resolve = pendingQuestions.get(id)
  pendingQuestions.delete(id)
  resolve?.(answer === true)
})

// Elimina uno o più elementi (file o cartelle del progetto) con UNA conferma. Un documento Markdown con il suo originale (DOCX/PDF convertito) se ne va
// insieme all'originale: lasciarlo farebbe riapparire l'originale come file da convertire (e cliccarlo per eliminarlo ricreerebbe il Markdown).
// Un elemento dentro un'altra cartella eliminata se ne va con quella. Risposta: i percorsi eliminati (per ogni elemento, prima lui, poi i suoi originali), o false se l'utente rinuncia.
// `confirm: false` solo per i file temporanei dell'assistente (`temp~…`, vedi temp-files.cjs): vanno comunque nel cestino, senza la domanda.
async function deletePaths(targets, { confirm = true } = {}) {
  const given = [...new Set((Array.isArray(targets) ? targets : [targets]).map((item) => resolveInProject(item)))]
  if (!given.length) return false
  if (given.some((item) => samePath(item, windowContext.project))) throw new Error(t('The project folder cannot be deleted from here'))
  const sources = given.filter((item) => !given.some((other) => other !== item && isSameOrInside(other, item)))
  const info = []
  for (const source of sources) {
    const isDirectory = (await fs.stat(source)).isDirectory()
    info.push({ source, isDirectory, originals: isDirectory ? [] : originalsOf(source) })
  }
  const withOriginals = info.filter((item) => item.originals.length)
  const originalsNote = (item) => t('Its original ({names}) will be moved to the trash too.', { names: item.originals.map((original) => path.basename(original)).join(', ') })
  let message
  let detail
  if (info.length === 1) {
    const [only] = info
    message = t('Delete "{basename}"?', { basename: path.basename(only.source) })
    detail = only.isDirectory
      ? t('The folder and all its contents will be moved to the trash.') + (fsSync.existsSync(owDir(only.source)) ? ` ${t('It is a sub-project: its history, notes and settings go with it.')}` : '')
      : t('The file will be moved to the trash.') + (only.originals.length ? ` ${originalsNote(only)}` : '')
  } else {
    const names = info.slice(0, 8).map((item) => `• ${path.basename(item.source)}${item.isDirectory ? '/' : ''}`)
    if (info.length > 8) names.push(t('And {count} more…', { count: info.length - 8 }))
    message = t('Delete {count} items?', { count: info.length })
    detail = [names.join('\n'), t('They will be moved to the trash.') + (withOriginals.length ? ` ${t('The DOCX/PDF originals of the documents are included.')}` : '')].join('\n\n')
  }
  if (confirm) {
    const confirmed = await confirmInApp({ message, detail, confirmLabel: t('Move to the trash'), danger: true })
    if (!confirmed) return false
  }
  const deleted = []
  const failures = []
  for (const item of info) {
    try {
      await shell.trashItem(item.source)
      deleted.push(item.source)
    } catch (error) {
      failures.push(error.message)
      continue
    }
    // Un originale che non si riesce a cestinare resta dov'è, senza far fallire il resto.
    for (const original of item.originals) {
      try { await shell.trashItem(original); deleted.push(original) } catch (error) { console.error('Originale non cestinato:', original, error.message) }
    }
  }
  if (!deleted.length && failures.length) throw new Error(failures[0])
  return deleted
}
const deletePath = (target, options) => deletePaths([target], options)

// Lingue del correttore: quelle del progetto, se impostate, altrimenti quelle generali (spellcheck.json).
function spellcheckFilePath() {
  return path.join(app.getPath('userData'), 'spellcheck.json')
}

function availableSpellLanguages() {
  const window = currentWindow()
  return window && !window.isDestroyed() ? window.webContents.session.availableSpellCheckerLanguages : []
}

function readGlobalSpellcheck() {
  try {
    const { languages } = JSON.parse(fsSync.readFileSync(spellcheckFilePath(), 'utf8'))
    if (Array.isArray(languages)) return languages.filter((language) => typeof language === 'string')
  } catch {}
  return [...new Set(['it', 'en-US', app.getLocale()])].filter((language) => availableSpellLanguages().includes(language))
}

function effectiveSpellcheck() {
  let projectLanguages = []
  try { if (windowContext.project) projectLanguages = projectFile.getSettings().spellcheck.languages } catch {}
  const available = availableSpellLanguages()
  return (projectLanguages.length ? projectLanguages : readGlobalSpellcheck()).filter((language) => available.includes(language))
}

function spellcheckState() {
  return { available: availableSpellLanguages(), global: readGlobalSpellcheck(), effective: effectiveSpellcheck() }
}

function applySpellcheck() {
  // Dove il sistema gestisce il correttore (nessun dizionario elencato) non si interviene.
  if (!availableSpellLanguages().length) return
  const { session } = currentWindow().webContents
  const languages = effectiveSpellcheck()
  session.setSpellCheckerEnabled(languages.length > 0)
  if (languages.length) session.setSpellCheckerLanguages(languages)
}

// Il menu contestuale di editor e campi di testo lo disegna il renderer (HTML, stile piatto): qui si inviano i dati del correttore.
function sendEditContextMenu(webContents, params) {
  if (!params.isEditable && !params.selectionText) return
  events.toContents(webContents, 'edit:context-menu', {
    x: params.x,
    y: params.y,
    isEditable: params.isEditable,
    misspelledWord: params.misspelledWord,
    suggestions: params.dictionarySuggestions.slice(0, 5),
    flags: params.editFlags,
  })
}

const convertibleExtensions = ['.docx', '.pdf']

async function listDirectory(directory) {
  const resolved = resolveInProject(directory)
  const entries = await fs.readdir(resolved, { withFileTypes: true })
  // L'albero mostra tutti i file (non nascosti), non solo quelli che si aprono: `openable` dice se OpenWriter può aprirli (documenti e immagini); gli altri
  // compaiono con un punto esclamativo, così una cartella con soli file di codice non sembra vuota.
  const visible = entries.filter((entry) => !entry.name.startsWith('.') && (!entry.isDirectory() || !hiddenDirectories.has(entry.name)))
  // Un DOCX/PDF che ha già il suo Markdown (stesso nome) non sta più in lista: compare sotto il Markdown, come originale in sola lettura.
  const stem = (entry) => path.basename(entry.name, path.extname(entry.name)).toLowerCase()
  const isMarkdown = (entry) => !entry.isDirectory() && path.extname(entry.name).toLowerCase() === '.md'
  const markdownNames = new Set(visible.filter(isMarkdown).map(stem))
  const originalOf = (entry) => !entry.isDirectory() && convertibleExtensions.includes(path.extname(entry.name).toLowerCase()) && markdownNames.has(stem(entry))
  const originals = new Map()
  for (const entry of visible.filter(originalOf)) originals.set(stem(entry), [...(originals.get(stem(entry)) || []), { name: entry.name, path: path.join(directory, entry.name) }])
  // Cosa c'è in una cartella: 'empty' (davvero niente: non si apre), 'hidden' (ci sono solo elementi nascosti: «Solo file nascosti», così non sembra vuota e non la si
  // cancella per errore) oppure null (ha qualcosa da mostrare).
  const emptiness = async (name) => {
    try {
      const inner = await fs.readdir(path.join(resolved, name), { withFileTypes: true })
      if (!inner.length) return 'empty'
      const shows = inner.some((item) => !item.name.startsWith('.') && (!item.isDirectory() || !hiddenDirectories.has(item.name)))
      return shows ? null : 'hidden'
    } catch { return null }
  }
  const shown = visible.filter((entry) => !originalOf(entry))
  const states = new Map(await Promise.all(shown.filter((entry) => entry.isDirectory()).map(async (entry) => [entry.name, await emptiness(entry.name)])))
  // I segni delle cartelle: `marks` quelli propri, `excluded` se l'elemento sta dentro (o è) una cartella esclusa. Un file rovinato non deve svuotare l'albero.
  let marked = []
  try { marked = folderMarks.list() } catch (error) { console.error('Segni delle cartelle non letti:', error.message) }
  const excluded = marked.filter((item) => item.marks.includes('excluded')).map((item) => item.path)
  const marksOf = (name) => {
    const relative = path.relative(windowContext.project, path.join(resolved, name)).split(path.sep).join('/')
    const own = marked.find((item) => samePath(path.join(windowContext.project, item.path), path.join(resolved, name)))
    return { ...(own ? { marks: own.marks } : {}), ...(isExcluded(excluded, relative) ? { excluded: true } : {}) }
  }
  return shown
    // Una cartella con una `.ow` propria è un sotto-progetto: l'explorer la distingue dalle altre.
    .map((entry) => ({
      name: entry.name,
      path: path.join(directory, entry.name),
      isDirectory: entry.isDirectory(),
      ...(windowContext.project ? marksOf(entry.name) : {}),
      isProject: entry.isDirectory() && fsSync.existsSync(owDir(path.join(resolved, entry.name))),
      ...(entry.isDirectory() && states.get(entry.name) ? { emptiness: states.get(entry.name) } : {}),
      // Documenti e immagini si aprono come sempre; ogni altro file che non sia di un tipo noto come binario si apre nel lettore testuale (se poi non è testo lo dice).
      ...(!entry.isDirectory() ? { openable: listedExtensions.includes(path.extname(entry.name).toLowerCase()) || !textFiles.isBinaryName(entry.name) } : {}),
      ...(isMarkdown(entry) && originals.has(stem(entry)) ? { originals: originals.get(stem(entry)) } : {}),
    }))
    .sort((left, right) => Number(right.isDirectory) - Number(left.isDirectory) || left.name.localeCompare(right.name, 'it', { sensitivity: 'base' }))
}

// Percorso iniziale di una finestra di scelta: un nome nella cartella del documento (se si conosce) o, altrimenti, in quella del progetto aperto. Senza un percorso
// il sistema riparte dall'ultima cartella usata, che può essere quella di un altro progetto.
function startingPath(name, documentPath) {
  const directory = documentPath && path.isAbsolute(String(documentPath)) ? path.dirname(String(documentPath)) : windowContext.project || app.getPath('documents')
  return path.join(directory, name)
}

async function chooseSavePath({ filePath, saveAs, filters, defaultPath }) {
  if (filePath && !saveAs) return filePath

  const result = await saveDialog({
    defaultPath: filePath || defaultPath,
    filters,
  })

  return result.canceled ? null : result.filePath
}

// Pagina stampabile del documento: stesso foglio di stile per l'esportazione in PDF e per la stampa.
function printableHtml(html) {
  return `<!doctype html><html><head><meta charset="UTF-8"><style>
    @page { size: A4; margin: 2cm; }
    body { font-family: Arial, sans-serif; color: #111827; line-height: 1.6; font-size: 11pt; }
    h1, h2, h3, h4, h5, h6, p, ul, ol, blockquote, pre, table { margin: 0 0 12px; }
    h1, h2, h3, h4, h5, h6 { line-height: 1.25; break-after: avoid; }
    h1 { font-size: 22pt; } h2 { font-size: 17pt; } h3 { font-size: 14pt; } h4, h5, h6 { font-size: 12pt; }
    ul { list-style: disc; padding-left: 22px; } ol { list-style: decimal; padding-left: 22px; }
    blockquote { border-left: 3px solid #64748b; padding-left: 12px; color: #475569; }
    pre { padding: 12px; background: #f1f5f9; white-space: pre-wrap; break-inside: avoid; }
    code { font-family: monospace; }
    img { max-width: 100%; height: auto; break-inside: avoid; }
    table { border-collapse: collapse; } th, td { border: 1px solid #cbd5e1; padding: 4px 8px; }
    a { color: #1d4ed8; }
  </style></head><body>${html}</body></html>`
}

// Un indirizzo data: troppo lungo (molte immagini incorporate, o tanti documenti) non si carica (ERR_INVALID_URL): oltre questa soglia la pagina passa da un file temporaneo.
const MAX_PRINT_DATA_URL = 1500000
async function loadPrintable(html) {
  const printWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  const page = printableHtml(withMathMl(html))
  const address = `data:text/html;charset=utf-8,${encodeURIComponent(page)}`
  if (address.length <= MAX_PRINT_DATA_URL) await printWindow.loadURL(address)
  else {
    const file = path.join(require('node:os').tmpdir(), `openwriter-print-${require('node:crypto').randomUUID()}.html`)
    await fs.writeFile(file, page, 'utf8')
    printWindow.once('closed', () => { fs.rm(file, { force: true }).catch(() => {}) })
    try { await printWindow.loadFile(file) } catch (error) { printWindow.close(); throw error }
  }
  // Le immagini (anche quelle del progetto, servite da ow-file://) devono essere caricate prima di stampare.
  await printWindow.webContents.executeJavaScript('Promise.all(Array.from(document.images).map((image) => (image.complete ? 1 : new Promise((resolve) => { image.onload = image.onerror = resolve }))))')
  return printWindow
}

// Le formule per il DOCX: Word non legge KaTeX, quindi ognuna diventa un'immagine PNG, disegnata da una pagina nascosta con gli stili e i caratteri di KaTeX.
async function renderFormulaImages(formulas) {
  const katex = require('katex')
  const win = new BrowserWindow({ show: false, width: 1400, height: 700, backgroundColor: '#ffffff', webPreferences: { sandbox: true, offscreen: true } })
  const file = path.join(require('node:os').tmpdir(), `openwriter-math-${require('node:crypto').randomUUID()}.html`)
  try {
    const stylesheet = require('node:url').pathToFileURL(require.resolve('katex/dist/katex.min.css')).href
    const items = formulas.map(({ tex, display }, index) => `<div class="f" id="f${index}">${katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', trust: false })}</div>`)
    await fs.writeFile(file, `<!doctype html><html><head><meta charset="UTF-8"><link rel="stylesheet" href="${stylesheet}"><style>
      body { margin: 0; background: #fff; color: #111827; font-size: 16px; }
      .f { display: none; position: absolute; left: 0; top: 0; padding: 4px 6px; background: #fff; }
      .f .katex-display { margin: 0; }
    </style></head><body>${items.join('')}</body></html>`, 'utf8')
    await win.loadFile(file)
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)')
    const images = []
    for (let index = 0; index < formulas.length; index += 1) {
      const rect = await win.webContents.executeJavaScript(`(() => { document.querySelectorAll('.f').forEach((node) => { node.style.display = node.id === 'f${index}' ? 'block' : 'none' }); const box = document.getElementById('f${index}'); box.style.width = 'max-content'; const r = box.getBoundingClientRect(); return { width: Math.ceil(r.width), height: Math.ceil(r.height) } })()`)
      if (!rect.width || !rect.height || rect.width > 1400 || rect.height > 700) { images.push(null); continue }
      // La prima immagine dopo il caricamento (o dopo un cambio di formula) può non essere ancora disegnata: si riprova per poco.
      let picture = null
      for (let attempt = 0; attempt < 8 && !picture; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 60))
        try { picture = await win.webContents.capturePage({ x: 0, y: 0, width: rect.width, height: rect.height }) } catch { picture = null }
      }
      if (!picture) { images.push(null); continue }
      images.push(picture.isEmpty() ? null : { src: `data:image/png;base64,${picture.toPNG().toString('base64')}`, width: rect.width, height: rect.height })
    }
    return images
  } catch (error) {
    console.error('Formule non disegnate:', error)
    return formulas.map(() => null)
  } finally {
    win.close()
    fs.rm(file, { force: true }).catch(() => {})
  }
}
const toDocx = async (html, title) => require('html-to-docx')(`<html><body>${await withMathImages(html, renderFormulaImages)}</body></html>`, null, { title })

async function exportPdf(html, filePath) {
  const printWindow = await loadPrintable(html)
  try {
    const pdf = await printWindow.webContents.printToPDF({ printBackground: true })
    await fs.writeFile(filePath, pdf)
  } finally {
    printWindow.close()
  }
}

// Stampa con la finestra di dialogo del sistema; restituisce true se il lavoro è stato inviato alla stampante.
async function printDocument(html) {
  const printWindow = await loadPrintable(html)
  try {
    return await new Promise((resolve) => { printWindow.webContents.print({ printBackground: true }, (success) => resolve(success)) })
  } finally {
    printWindow.close()
  }
}

const defaultWindowState = { width: 1280, height: 800, maximized: false }

function windowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json')
}

// Ripristina posizione e dimensioni solo se la finestra cade ancora su uno schermo collegato.
function loadWindowState() {
  try {
    const saved = JSON.parse(fsSync.readFileSync(windowStatePath(), 'utf8'))
    const state = { ...defaultWindowState, width: Number(saved.width) || defaultWindowState.width, height: Number(saved.height) || defaultWindowState.height, maximized: saved.maximized === true }
    if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      const visible = screen.getAllDisplays().some(({ workArea }) => saved.x < workArea.x + workArea.width - 50 && saved.x + state.width > workArea.x + 50 && saved.y >= workArea.y - 10 && saved.y < workArea.y + workArea.height - 50)
      if (visible) Object.assign(state, { x: saved.x, y: saved.y })
    }
    return state
  } catch {
    return { ...defaultWindowState }
  }
}

function trackWindowState(window, initial) {
  let timer
  let state = { ...initial }

  const capture = () => {
    if (window.isDestroyed()) return
    state.maximized = window.isMaximized()
    // Da massimizzata o a schermo intero i bounds sono quelli dello schermo: si tengono gli ultimi "normali".
    if (!state.maximized && !window.isMinimized() && !window.isFullScreen()) Object.assign(state, window.getBounds())
  }
  const persist = () => {
    try { fsSync.writeFileSync(windowStatePath(), JSON.stringify(state)) } catch (error) { console.error(error) }
  }
  const schedule = () => {
    capture()
    clearTimeout(timer)
    timer = setTimeout(persist, 400)
  }

  for (const event of ['resize', 'move', 'maximize', 'unmaximize']) window.on(event, schedule)
  window.on('close', () => { clearTimeout(timer); capture(); persist() })
}

// Apre una finestra con un contesto suo: carica il progetto (`project`, oppure l'ultimo aperto se è la prima) e poi la crea. Restituisce la finestra.
async function openWindow({ project = '' } = {}) {
  const context = events.count() || lastEntry.window ? makeContext() : lastEntry.context
  context.first = !lastEntry.window && !events.count()
  const entry = { window: null, context }
  await ambient.run(entry, () => loadProject(project))
  return createWindow(context)
}

function createWindow(context) {
  const windowState = loadWindowState()
  // Le finestre successive alla prima si sfalsano un poco, per non sovrapporsi esattamente.
  const others = events.count()
  if (others && Number.isFinite(windowState.x) && Number.isFinite(windowState.y)) { windowState.x += 32 * others; windowState.y += 32 * others }
  // Tasti Indietro / Avanti del mouse e della tastiera multimediale (Windows): navigazione nella cronologia dei salti del documento.
  const navigationCommand = { 'browser-backward': 'nav-back', 'browser-forward': 'nav-forward' }
  const win = new BrowserWindow({
    width: windowState.width,
    height: windowState.height,
    x: windowState.x,
    y: windowState.y,
    minWidth: 800,
    minHeight: 600,
    // Icona dell'app e colore di fondo iniziale (lo scuro antracite), per non far lampeggiare di bianco l'apertura.
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#18181a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  })

  const entry = { window: win, context }
  lastEntry = entry
  ambient.run(entry, applySpellcheck)
  // Con più finestre lo spazio di lavoro attivo (nel file dei dati dell'app) può essere cambiato dall'altra: al ritorno in primo piano il selettore e l'elenco si rileggono.
  events.register(win, context)
  win.on('focus', () => { notifyWorkspaces(); ambient.run(entry, buildMenu) })
  win.on('closed', () => ambient.run(entry, () => { stopWorkspaceWatch(); configureSemantic() }))
  win.on('app-command', (_event, command) => { if (navigationCommand[command]) events.toContents(win.webContents, 'app:command', navigationCommand[command]) })
  // Se il processo dell'interfaccia muore la finestra resta vuota e la console non dice nulla: si registra il motivo e si riprova a ricaricare (al massimo due volte).
  let reloads = 0
  win.webContents.on('render-process-gone', (_event, details) => {
    logCrash(`render-process-gone: ${details.reason} (codice ${details.exitCode})`)
    // Domande in attesa di risposta: la pagina che le avrebbe mostrate non c'è più.
    for (const resolve of pendingQuestions.values()) resolve(false)
    pendingQuestions.clear()
    mcpBridge.rejectAll('The OpenWriter window stopped responding')
    if (details.reason !== 'clean-exit' && reloads < 2 && !win.isDestroyed()) {
      reloads += 1
      // Se l'app si sta chiudendo la finestra può esistere ancora mentre la sua pagina è già distrutta: ricaricarla farebbe un errore nel processo principale.
      setTimeout(() => {
        try { if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.reload() } catch { /* la finestra si sta chiudendo */ }
      }, 500)
    }
  })
  win.webContents.on('unresponsive', () => logCrash('la finestra non risponde'))
  win.webContents.on('responsive', () => logCrash('la finestra risponde di nuovo'))
  win.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => { if (isMainFrame) logCrash(`caricamento non riuscito: ${description} (${code}) ${url}`) })
  win.webContents.on('context-menu', (_event, params) => sendEditContextMenu(win.webContents, params))

  if (windowState.maximized) win.maximize()
  trackWindowState(win, windowState)

  // La scheda del browser è un <webview> isolato: niente preload, niente Node, partizione dedicata (quella del browser o quella isolata degli agenti), solo http(s).
  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload
    webPreferences.nodeIntegration = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    if (!BROWSER_PARTITIONS.has(params.partition)) params.partition = BROWSER_PARTITION
    if (params.src && !/^(https?:|about:blank)/i.test(params.src) && !PDF_FILE_URL.test(params.src)) event.preventDefault()
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isDevelopment) {
    // OPENWRITER_DEV_URL permette di puntare a un altro dev server (es. per le prove automatiche).
    win.loadURL(process.env.OPENWRITER_DEV_URL || 'http://127.0.0.1:5173')
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'))
  }
  return win
}

ipcMain.handle('document:open', openDocument)
// Lettore testuale: apre e salva file di testo qualsiasi, senza interpretarli (text-file.cjs).
// Formattazione del testo con caratteri Unicode (vedi unicode-text.cjs): funzioni pure, qui perché la pagina non carica l'analizzatore Markdown del processo principale.
// Il testo è quello selezionato (o tutto il file) del lettore testuale, che non supera il limite di lettura; si accetta un po' di più per chi converte un documento intero.
const TEXT_FORMAT_LIMIT = 2 * 1024 * 1024
const formatInput = (value) => {
  const text = String(value ?? '')
  if (text.length > TEXT_FORMAT_LIMIT) throw new Error(t('The text is too long to convert'))
  return text
}
// Le lettere accentate restano normali, salvo richiesta: l'accento combinato su una lettera con stile lo disegnano male molti programmi (il Blocco note, per esempio).
const formatAccents = (value) => (value === 'combine' ? 'combine' : 'keep')
ipcMain.handle('text-format:styles', () => unicodeText.styleMenu())
ipcMain.handle('text-format:stylize', (_event, { text, style, accents } = {}) => unicodeText.stylize(formatInput(text), [].concat(style ?? []).map(String), { accents: formatAccents(accents) }))
ipcMain.handle('text-format:apply', (_event, { text, style, accents } = {}) => unicodeText.applyStyle(formatInput(text), String([].concat(style ?? [])[0] ?? ''), { accents: formatAccents(accents) }))
ipcMain.handle('text-format:unstyle', (_event, text) => unicodeText.unstyle(formatInput(text)))
ipcMain.handle('text-format:to-text', (_event, { text, family, links, accents } = {}) => unicodeText.markdownToText(formatInput(text), { family: family === 'serif' ? 'serif' : 'sans', links: links === 'text' ? 'text' : 'inline', accents: formatAccents(accents) }))
ipcMain.handle('text-format:to-markdown', (_event, { text, escape, unmapped } = {}) => unicodeText.textToMarkdown(formatInput(text), { escape: escape !== false, unmapped: unmapped === 'plain' ? 'plain' : 'keep' }))
ipcMain.handle('text:open', async (_event, filePath) => readTextForTab(resolveTextPath(filePath)))
ipcMain.handle('text:save', async (_event, { filePath, text, eol, bom, encoding, saveAs, expectedText }) => {
  let target = filePath && !saveAs ? resolveTextPath(filePath) : null
  if (!target) {
    const result = await saveDialog({ kind: 'document', defaultPath: filePath || startingPath(t('New text file.txt')), filters: [{ name: t('All files'), extensions: ['*'] }] })
    if (result.canceled) return null
    target = result.filePath
    userTextPaths.add(path.resolve(target))
  }
  try { return saveText(projectFile, target, text, { eol, bom, encoding, expectedText, saveAs }) } catch (error) {
    if (error.code === 'UNENCODABLE') throw new Error(t('This file is saved as Windows-1252, which cannot hold some of the characters you typed: choose UTF-8 in the status bar, then save.'))
    throw error
  }
})
ipcMain.handle('document:open-path', async (_event, filePath, { original = false, convert = false } = {}) => {
  // Un documento collegato al progetto sta fuori dalla sua cartella ma si apre (e si modifica) lì dov'è.
  const target = linksStore.has(filePath) ? path.resolve(filePath) : resolveInProject(filePath)
  const stats = await fs.stat(target).catch(() => null)
  if (!stats) throw new Error(t('Could not open the file'))
  if (stats.isDirectory()) throw new Error(t('Not a file'))
  const document = await readDocument(target)
  // L'originale (DOCX/PDF) sotto un Markdown si apre così com'è, in sola lettura, senza convertirlo.
  if (original) return { ...document, readOnly: true }
  if (document.format === 'markdown') return document
  // Se il DOCX/PDF ha già un Markdown con lo stesso nome (fatto dall'utente), si apre quello.
  const markdownPath = target.replace(/\.[^.\\/]+$/, '.md')
  if (fsSync.existsSync(markdownPath)) return readDocument(markdownPath)
  // L'utente che apre un DOCX/PDF lo vede com'è, in sola lettura, e non si crea nessun file: la conversione la sceglie lui («Converti in Markdown»).
  // Chi ci lavora sopra (l'assistente, gli agenti: `convert`) ha bisogno di un Markdown modificabile con lo stesso nome, che si crea subito.
  if (convert) return { ...document, convertTo: markdownPath }
  return { ...document, readOnly: true }
})
ipcMain.handle('document:reopen', async (_event, filePath, options) => {
  try {
    const document = await readSessionDocument(filePath, { preserve: Boolean(options && !options.heldElsewhere) })
    return preserveReload(projectFile, document, options)
  } catch (error) {
    // Rilettura di un documento aperto (`options`) che nel frattempo è stato spostato o tolto: non c'è niente da rileggere, e non è un errore.
    if (options && error.code === 'ENOENT') return null
    throw error
  }
})
// L'insieme dei documenti che questa finestra vuole modificare: → { refused } (quelli che un'altra finestra sta già modificando). Chiamata a ogni cambio delle schede.
ipcMain.handle('documents:set-held', (event, paths) => documentOwners.setHeld({ sender: event.sender, paths }))
ipcMain.handle('documents:focus-owner', (_event, filePath) => documentOwners.focusOwner(String(filePath || '')))
// Server MCP per gli agenti esterni (vedi mcp-server.cjs): installato si avvia con il programma stesso (ELECTRON_RUN_AS_NODE), in sviluppo con Node.js.
ipcMain.handle('mcp:get-config', () => {
  const server = path.join(__dirname, 'mcp-server.cjs')
  const args = [server, '--data', app.getPath('userData')]
  return app.isPackaged
    ? { packaged: true, platform: process.platform, command: process.execPath, args, env: { ELECTRON_RUN_AS_NODE: '1' } }
    : { packaged: false, platform: process.platform, command: 'node', args, env: {} }
})
ipcMain.handle('session:load', () => loadSession({ startup: true }))
ipcMain.handle('session:save', (_event, session) => saveSession(session))
ipcMain.on('session:save-sync', (event, session) => {
  try { saveSession(session) } catch (error) { console.error(error) }
  event.returnValue = true
})
// Impostazioni e contesto di un progetto qualsiasi dell'elenco (non solo di quello aperto).
const projectFileFor = (directory) => {
  const target = path.resolve(String(directory || ''))
  if (!fsSync.existsSync(target) || !fsSync.statSync(target).isDirectory()) throw new Error(t('The project folder no longer exists'))
  return { target, file: createProjectFile({ getProjectPath: () => target }) }
}
ipcMain.handle('projects:get-settings', (_event, directory) => {
  const { file } = projectFileFor(directory)
  return file.getSettings()
})
ipcMain.handle('projects:save-settings', async (_event, { directory, settings } = {}) => {
  const { target, file } = projectFileFor(directory)
  file.initialize()
  const saved = file.saveSettings(settings)
  await projectCache.refresh(target)
  if (windowContext.project && samePath(windowContext.project, target)) { applySpellcheck(); applyKnowledgeChoice(target, saved.options.searchIndex) } else if (!saved.options.searchIndex) knowledge.clear(target).catch(() => {})
  // Chi condivide o smette di condividere cambia ciò che gli altri progetti vedono (e quali vettori calcolare).
  if (windowContext.project && !samePath(windowContext.project, target)) configureSemantic()
  return saved
})
// Icona di un progetto (anche non aperto): un'immagine in `.ow`, ridimensionata; qui si legge, si sceglie e si toglie.
ipcMain.handle('projects:get-icon', (_event, directory) => projectCache.icon(String(directory || '')))
// Scelta in due tempi: qui si sceglie il file e se ne legge il contenuto (l'interfaccia lo decodifica e lo ridimensiona);
// poi `projects:save-icon` salva il risultato.
ipcMain.handle('projects:pick-icon', async () => {
  const result = await openDialog({ kind: 'image', title: t('Choose the project icon'), properties: ['openFile'], filters: [{ name: t('Image'), extensions: projectIcon.ICON_EXTENSIONS }] })
  if (result.canceled || !result.filePaths[0]) return null
  return projectIcon.readSource(result.filePaths[0])
})
ipcMain.handle('projects:save-icon', async (_event, { directory, kind, data } = {}) => {
  const { target, file } = projectFileFor(directory)
  file.initialize()
  const saved = projectIcon.saveIcon(target, kind, data)
  await projectCache.refresh(target)
  return saved
})
ipcMain.handle('projects:remove-icon', async (_event, directory) => {
  const { target } = projectFileFor(directory)
  projectIcon.removeIcon(target)
  await projectCache.refresh(target)
  return true
})
// Copia il contesto per l'assistente (context.md, gli altri .md di istruzioni e le skill in .ow) da un progetto a un altro.
// Configurazione condivisibile del progetto (contesto, skill, impostazioni; vedi project-pack.cjs): si esporta in un file e si importa in un altro progetto.
ipcMain.handle('projects:export-setup', async (_event, { directory } = {}) => {
  const { target, file } = projectFileFor(directory)
  const settings = file.getSettings()
  const base = (settings.name || path.basename(target)).replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 60) || 'project'
  const result = await dialog.showSaveDialog(currentWindow(), {
    title: t('Export the project setup'),
    defaultPath: path.join(windowContext.project || target, `${base} - setup.json`),
    filters: [{ name: t('OpenWriter project setup'), extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return null
  const pack = projectPack.buildPack({ settings, directory: target, appVersion: app.getVersion() })
  await fs.writeFile(result.filePath, JSON.stringify(pack, null, 2), 'utf8')
  return { path: result.filePath, ...projectPack.summarize({ ...pack, exportedAt: pack.exportedAt, app: pack.app, instructionFiles: pack.instructionFiles, skills: pack.skills }) }
})
// Importazione in due tempi: si sceglie e si legge il file (con un riepilogo da mostrare), poi si applica con le opzioni scelte.
const pendingSetups = new Map()
ipcMain.handle('projects:import-setup-choose', async () => {
  const result = await openDialog({
    title: t('Import a project setup'),
    defaultPath: windowContext.project || undefined,
    properties: ['openFile'],
    filters: [{ name: t('OpenWriter project setup'), extensions: ['json'] }],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const stat = await fs.stat(result.filePaths[0])
  if (stat.size > 5 * 1024 * 1024) throw new Error(t('The setup file is too large'))
  const pack = projectPack.parsePack(await fs.readFile(result.filePaths[0], 'utf8'))
  const id = require('node:crypto').randomUUID()
  if (pendingSetups.size >= 5) pendingSetups.delete(pendingSetups.keys().next().value)
  pendingSetups.set(id, pack)
  return { id, fileName: path.basename(result.filePaths[0]), ...projectPack.summarize(pack) }
})
ipcMain.handle('projects:import-setup-apply', (_event, { id, directory, mode, overwrite, applySettings } = {}) => {
  const pack = pendingSetups.get(String(id))
  if (!pack) throw new Error(t('The setup file is no longer loaded: choose it again'))
  const { target, file } = projectFileFor(directory)
  const outcome = projectPack.applyPack({ pack, file, directory: target, mode: mode === 'append' ? 'append' : 'replace', overwrite: overwrite === true, applySettings: applySettings !== false })
  pendingSetups.delete(String(id))
  if (windowContext.project && samePath(windowContext.project, target)) applySpellcheck()
  return outcome
})
ipcMain.handle('projects:copy-context', (_event, { from, to, mode } = {}) => {
  const source = projectFileFor(from)
  const destination = projectFileFor(to)
  if (samePath(source.target, destination.target)) throw new Error(t('Choose a different project'))
  destination.file.initialize()
  const sourceSettings = source.file.getSettings()
  const incoming = String(sourceSettings.ai?.context || '')
  const extras = sourceSettings.ai?.extraContext || []
  const skillsSource = path.join(owDir(source.target), 'skills')
  const skillFiles = fsSync.existsSync(skillsSource) ? fsSync.readdirSync(skillsSource).filter((name) => /\.md$/i.test(name)) : []
  if (!incoming.trim() && !extras.length && !skillFiles.length) throw new Error(t('The source project has no context'))
  const current = destination.file.getSettings()
  const existing = String(current.ai?.context || '')
  const merged = mode === 'append' && existing.trim() ? `${existing.trimEnd()}\n\n${incoming}` : incoming
  destination.file.saveSettings({ name: current.name, ai: { context: merged, language: current.ai.language, documentLanguage: current.ai.documentLanguage }, options: current.options, spellcheck: current.spellcheck })
  // Gli altri file di istruzioni si copiano solo se nel progetto di destinazione non esistono già.
  let copied = 0
  for (const extra of extras) {
    const target = path.join(owDir(destination.target), extra.name)
    if (fsSync.existsSync(target)) continue
    fsSync.writeFileSync(target, extra.text)
    copied += 1
  }
  for (const name of skillFiles) {
    const target = path.join(owDir(destination.target), 'skills', name)
    if (fsSync.existsSync(target)) continue
    fsSync.mkdirSync(path.dirname(target), { recursive: true })
    fsSync.copyFileSync(path.join(skillsSource, name), target)
    copied += 1
  }
  return { characters: destination.file.getSettings().ai.context.length, extraFiles: copied }
})
// Skill di scrittura. La catena dei progetti viene dal documento attivo o, con `directory`, da un progetto dell'elenco
// (es. un sotto-progetto nelle sue impostazioni); senza progetto restano solo le skill globali.
const skillChain = ({ document, directory } = {}) => {
  if (directory) return projectFileFor(directory).file.getContextChain()
  return projectFile.getContextChain(document || null)
}
ipcMain.handle('skills:list', (_event, request) => {
  const chain = skillChain(request)
  return { ...skillsStore.list(chain), defaults: [...new Set(chain.flatMap((owner) => owner.activeSkills || []))], chain: chain.map(({ base, name, path: relative, activeSkills }) => ({ base, name, path: relative, activeSkills })) }
})
ipcMain.handle('skills:get', (_event, request) => skillsStore.get(request || {}))
ipcMain.handle('skills:save', (_event, request) => skillsStore.save(request || {}))
ipcMain.handle('skills:delete', (_event, request) => skillsStore.remove(request || {}))
ipcMain.handle('skills:parse', (_event, markdown) => skillsStore.parse(markdown))
// Skill da un file Markdown con le direttive: si legge e si interpreta, il salvataggio avviene dopo la revisione nell'editor.
ipcMain.handle('skills:import-file', async () => {
  const result = await openDialog({ defaultPath: windowContext.project || undefined, properties: ['openFile'], filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }] })
  if (result.canceled || !result.filePaths[0]) return null
  const file = result.filePaths[0]
  const stat = await fs.stat(file)
  if (stat.size > MAX_SKILL_FILE_BYTES) throw new Error(t('The file is too large to be a skill (max {count} characters)', { count: MAX_SKILL_CHARS }))
  return skillFromMarkdown(await fs.readFile(file, 'utf8'), path.basename(file))
})
ipcMain.handle('skills:open-folder', (_event, { scope, base } = {}) => shell.openPath(skillsStore.openFolder(scope, base)))
ipcMain.handle('skills:set-active', (_event, { directory, active } = {}) => {
  if (directory) {
    const { file } = projectFileFor(directory)
    file.initialize()
    return file.setActiveSkills(active)
  }
  return projectFile.setActiveSkills(active)
})
ipcMain.handle('project:get-settings', () => projectFile.getSettings())
// Dove stanno i dati di un progetto: dentro la sua cartella (`.ow`) o nei dati dell'app. Le schede aperte su un file spostato lo seguono e la sorveglianza riparte.
ipcMain.handle('projects:set-data-location', (_event, { directory, external } = {}) => {
  const { target, file } = projectFileFor(directory)
  const before = owDir(target)
  try {
    if (!setExternal(target, Boolean(external))) return file.getSettings()
  } catch (error) {
    if (error.code === 'OW_EXISTS') throw new Error(t('The project folder already contains a .ow folder: remove or rename it first'))
    throw error
  }
  // Rimessi dentro, la cartella va di nuovo nascosta e protetta dal suo .gitignore.
  if (!external) file.initialize()
  announceMoved(before, owDir(target))
  projectCache.refresh(target).catch((error) => console.error('Progetto non letto:', error.message))
  for (const entry of events.list()) {
    if (entry.context.project && samePath(entry.context.project, target)) ambient.run(entry, watchWorkspace)
  }
  events.toProject(target, 'workspace:changed', null)
  return file.getSettings()
})
// Il modello AI di un progetto qualsiasi (anche non aperto, o un sotto-progetto; null = quello generale): si salva da solo, dalla finestra apposita.
ipcMain.handle('projects:set-model-choice', (_event, { directory, choice } = {}) => {
  const { file } = projectFileFor(directory)
  file.initialize()
  return file.setModelChoice(choice)
})
// Azioni rapide del progetto aperto (vedi project-file.cjs).
ipcMain.handle('project:set-quick-actions', (_event, value) => projectFile.setQuickActions(value))
// Le azioni rapide di un progetto qualsiasi (anche non aperto, o un sotto-progetto), dalle sue impostazioni.
ipcMain.handle('projects:set-quick-actions', (_event, { directory, value } = {}) => {
  const { file } = projectFileFor(directory)
  file.initialize()
  return file.setQuickActions(value)
})
ipcMain.handle('project:set-ai-options', (_event, value) => projectFile.setAiOptions(value))
// Contesto dell'assistente per il documento attivo: le istruzioni di tutti i progetti coinvolti, dal più esterno al più vicino.
ipcMain.handle('project:context-chain', (_event, filePath) => projectFile.getContextChain(filePath))
ipcMain.handle('project:save-settings', (_event, settings) => {
  const saved = projectFile.saveSettings(settings)
  applySpellcheck()
  applyKnowledgeChoice(windowContext.project, saved.options.searchIndex)
  return saved
})
// Chat in streaming: gli eventi (testo, ragionamento, stato) arrivano al renderer man mano, e la richiesta si può interrompere.
ipcMain.handle('ai:chat-stream', async (event, { requestId, messages, tools, reasoningCap, use, selection, temperature }) => {
  const controller = new AbortController()
  aiRequests.set(requestId, controller)
  try {
    return await aiProviders.chatStream(messages, {
      signal: controller.signal,
      tools: Array.isArray(tools) ? tools : [],
      reasoningCap: reasoningCap === 'low' || reasoningCap === 'instant' ? reasoningCap : null,
      temperature: cleanTemperature(temperature),
      selection: selection && typeof selection === 'object' ? selection : null,
      use: use && typeof use === 'object' ? { provider: String(use.provider || ''), model: String(use.model || '') } : null,
      onEvent: (payload) => { events.toContents(event.sender, 'ai:stream', { requestId, event: payload }) },
    })
  } catch (error) {
    // Un'interruzione voluta non è un errore: si risponde null e il preload la riconverte in un rifiuto lato renderer.
    if (error.name === 'AbortError') return null
    throw error
  } finally {
    aiRequests.delete(requestId)
  }
})
ipcMain.handle('ai:cancel', (_event, requestId) => { aiRequests.get(requestId)?.abort(); return true })
// Ricerca nei file per l'assistente: vale anche per le cartelle di riferimento (`@sigla/…`), i cui percorsi tornano con il prefisso.
ipcMain.handle('tools:related', (_event, args = {}) => projectTools.related(args.path, { memories: memoryStore.list() }))
ipcMain.handle('tools:search-files', async (_event, args = {}) => {
  const { tools, relative, prefix } = await toolsFor(String(args.path || ''))
  const result = await tools.search({ ...args, path: relative || '.' })
  if (prefix && result.results) result.results = result.results.map((entry) => ({ ...entry, path: withPrefix(prefix, entry.path) }))
  return formatSearch(result)
})
// Acceso o spento dalle impostazioni del progetto: spento, l'indice del progetto si svuota (si ricostruisce riaccendendolo).
function applyKnowledgeChoice(directory, enabled) {
  if (!directory) return
  const isOpen = windowContext.project && samePath(windowContext.project, directory)
  if (isOpen) windowContext.knowledgeOn = enabled !== false
  if (enabled === false) { knowledge.clear(directory).catch(() => {}); if (isOpen) { stopReferenceWatch(); configureSemantic() } }
  else if (isOpen) startKnowledge()
}
// Ricerca per significato: stato dei pacchetti (scaricati o no), dispositivo scelto e in uso, scheda video e avanzamento dei vettori per il progetto aperto.
// `pack` è il pacchetto del dispositivo in uso (o di quello scelto, se nessuno è installato): è ciò che mostrano le impostazioni del progetto.
async function semanticStatus(directory) {
  const target = directory ? path.resolve(String(directory)) : windowContext.project
  const isOpen = Boolean(windowContext.project && target && samePath(windowContext.project, target))
  const enabled = isOpen ? windowContext.knowledgeOn : Boolean(target && (await projectCache.look(target)).searchIndex)
  const wanted = wantedDevice()
  const using = activeDevice()
  const result = {
    pack: semanticPacks[using || wanted].status(),
    packs: { cpu: semanticPacks.cpu.status(), gpu: semanticPacks.gpu.status() },
    device: wanted,
    activeDevice: using,
    gpu: { info: gpuInfo, failure: gpuFailure, power: wantedPower() },
    enabled,
    allowed: semanticAllowed(),
    progress: null,
  }
  const targets = isOpen ? semanticTargets() : []
  if (targets.length && knowledge.available) {
    try { result.progress = await knowledge.semanticStatus(targets) } catch (error) { result.progress = { error: error.message } }
  }
  return result
}
ipcMain.handle('semantic:status', (_event, directory) => semanticStatus(directory))
// Interruttore globale del modello (Impostazioni → Modelli locali): spento, nessun progetto lo usa e i calcoli si fermano.
ipcMain.handle('semantic:set-enabled', async (_event, enabled) => {
  setPreferenceValue(EMBEDDINGS_PREFERENCE, enabled ? 'on' : 'off')
  await configureSemantic()
  return semanticStatus()
})
// Dispositivo del calcolo: 'cpu' o 'gpu' (se la scheda video non è supportata o manca il pacchetto, si usa la CPU finché non lo è). Scegliere di nuovo la GPU cancella l'ultimo guasto.
ipcMain.handle('semantic:set-device', async (_event, device) => {
  setPreferenceValue(DEVICE_PREFERENCE, device === 'gpu' ? 'gpu' : 'cpu')
  gpuFailure = null
  await configureSemantic()
  return semanticStatus()
})
// Quale scheda video preferire: la finestra della GPU si chiude (si riapre alla prossima richiesta con la nuova scelta) e la scheda scelta si rilegge.
ipcMain.handle('semantic:set-gpu-power', async (_event, power) => {
  setPreferenceValue(POWER_PREFERENCE, GPU_POWERS.includes(power) ? power : 'auto')
  gpuFailure = null
  gpuContext.release()
  try { gpuInfo = await gpuContext.probe() } catch (error) { gpuInfo = { webgpu: false, reason: error.message } }
  await configureSemantic()
  return semanticStatus()
})
// Chiede a WebGPU quale scheda userebbe (senza caricare il modello): l'interfaccia lo usa per dire se la GPU è supportata.
ipcMain.handle('semantic:probe-gpu', async () => {
  try { gpuInfo = await gpuContext.probe() } catch (error) { gpuInfo = { webgpu: false, reason: error.message } }
  return semanticStatus()
})
// Avanzamento dell'indice per la barra in fondo alla finestra: scansione dei file e vettori ancora da calcolare per il progetto aperto.
// Il conteggio dei vettori è una query su tutto l'indice (anche un secondo su un indice grande) e la barra lo chiede di continuo, da ogni finestra: lo stesso
// insieme di progetti riusa la risposta per qualche secondo e chi chiede mentre il conteggio è in corso ne attende l'esito invece di accodarne un altro.
const VECTOR_STATUS_TTL = 5000
const vectorStatusCache = new Map() // firma dei progetti → { at, value | promise }
function vectorProgress(targets) {
  const signature = targets.map((item) => knowledge.key(item)).sort().join('|')
  const known = vectorStatusCache.get(signature)
  if (known && (known.promise || Date.now() - known.at < VECTOR_STATUS_TTL)) return known.promise || Promise.resolve(known.value)
  const promise = knowledge.semanticStatus(targets)
    .then((status) => (!status.error && status.total > status.embedded ? { embedded: status.embedded, total: status.total } : null))
    .catch(() => null)
    .then((value) => { vectorStatusCache.clear(); vectorStatusCache.set(signature, { at: Date.now(), value }); return value })
  vectorStatusCache.set(signature, { at: Date.now(), promise })
  return promise
}
ipcMain.handle('knowledge:activity', async () => {
  const result = { scanning: knowledge.available && knowledge.syncing, vectors: null }
  const targets = semanticTargets()
  // Senza stato non c'è barra.
  if (targets.length && knowledge.available) result.vectors = await vectorProgress(targets)
  return result
})
const packKind = (device) => (device === 'gpu' ? 'gpu' : device === 'cpu' ? 'cpu' : wantedDevice())
// Scarica un pacchetto (qualche minuto): l'interfaccia ne segue l'avanzamento chiedendo lo stato. Niente parte da solo: è l'utente a chiederlo.
ipcMain.handle('semantic:install', async (_event, directory, device) => {
  const kind = packKind(device)
  await semanticPacks[kind].install()
  if (kind === 'gpu') gpuFailure = null
  await configureSemantic()
  return semanticStatus(directory)
})
// Toglie un pacchetto e i vettori di quel modello (quelli dell'altro dispositivo restano).
ipcMain.handle('semantic:remove', async (_event, directory, device) => {
  const kind = packKind(device)
  semanticPacks[kind].remove()
  if (kind === 'gpu') gpuContext.release()
  await configureSemantic({ purge: [semanticPacks[kind].id] })
  return semanticStatus(directory)
})
// Stato dell'indice di un progetto (aperto o no) e ricostruzione dai file.
async function knowledgeStatus(directory) {
  const target = directory ? path.resolve(String(directory)) : windowContext.project
  if (!target) return { enabled: false, available: false, files: 0, chunks: 0, updatedAt: null }
  const enabled = windowContext.project && samePath(windowContext.project, target) ? windowContext.knowledgeOn : (await projectCache.look(target)).searchIndex
  if (!knowledge.available) return { enabled, available: false, error: knowledge.error, files: 0, chunks: 0, updatedAt: null }
  try { return { enabled, available: true, ...(await knowledge.stats(target)) } } catch (error) { return { enabled, available: false, error: error.message, files: 0, chunks: 0, updatedAt: null } }
}
ipcMain.handle('project:knowledge-status', (_event, directory) => knowledgeStatus(directory))
ipcMain.handle('project:knowledge-rebuild', async (_event, directory) => {
  const target = directory ? path.resolve(String(directory)) : windowContext.project
  if (!target) throw new Error(t('No project open'))
  if (!knowledge.available) throw new Error(knowledge.error || 'The search index is not available')
  await knowledge.rebuild(target)
  // Un progetto aggiunto da poco può non essere ancora tra quelli di cui calcolare i vettori: senza, ricostruito l'indice non avrebbe mai il suo significato.
  await configureSemantic()
  return knowledgeStatus(target)
})
// Ricerca per rilevanza sull'indice (knowledge-index.cjs): passaggi con file e righe. Non vale per le cartelle di riferimento.
// Cosa sta fuori da un progetto e si cerca insieme ad esso: le cartelle di riferimento collegate e gli altri progetti che condividono. Per il progetto aperto sono quelle in uso;
// per un altro progetto (un agente esterno che lavora altrove) si leggono i suoi riferimenti. Senza progetto: tutti i progetti che condividono.
// `everything` (la ricerca della Home, che è dell'utente e non di un assistente): tutti i progetti con l'indice acceso, anche quelli che non condividono la loro conoscenza. Condividere
// decide solo cosa vedono gli ALTRI progetti e i loro assistenti; le informazioni, nel proprio indice, ci sono comunque.
async function outsideFor(base, { everything = false, granted = [], workspace } = {}) {
  if (base && windowContext.project && samePath(base, windowContext.project)) return outsideNow({ granted, workspace })
  const references = base ? await projectCache.references(base).catch(() => []) : []
  return outsideNow({ base, references, everything, granted, workspace })
}
// Segna le decisioni superate (le legge il thread del loro disco) e le mette in fondo, come markOutdated (decision-status.cjs).
async function withOutdated(results, locate) {
  const byRoot = new Map()
  results.forEach((result, id) => {
    const { root, relative, folders } = locate(result)
    if (!root || !folders.length) return
    if (!byRoot.has(root)) byRoot.set(root, [])
    byRoot.get(root).push({ id, relative, folders })
  })
  const found = new Map()
  await Promise.all([...byRoot].map(async ([root, items]) => {
    for (const { id, outdated } of await projectCache.outdated(root, items).catch(() => [])) found.set(id, outdated)
  }))
  const marked = results.map((result, id) => (found.has(id) ? { ...result, outdated: found.get(id) } : result))
  return [...marked.filter((result) => !result.outdated), ...marked.filter((result) => result.outdated)]
}
// Ricerca per rilevanza (e per significato, se c'è il modello) nel progetto, nei suoi riferimenti e negli altri progetti. Non dipende dal progetto aperto: `project` (un agente
// esterno) indica da quale progetto si cerca; senza, si usa quello aperto, e senza nessuno si cerca in tutti i progetti che condividono la loro conoscenza.
async function runKnowledgeSearch(args = {}, { project: asked = null, home = false, granted = [] } = {}) {
  const known = (directory) => Boolean((windowContext.project && samePath(directory, windowContext.project)) || projectsStore.list().some((item) => samePath(item.path, directory)))
  // `home`: la ricerca della Home non parte da nessun progetto, anche se uno è aperto: cerca in tutti quelli che condividono la conoscenza.
  const base = home ? null : asked && known(path.resolve(String(asked))) ? path.resolve(String(asked)) : (asked ? null : windowContext.project)
  const query = String(args.query || '').trim()
  if (!query) throw new Error('Missing parameter "query"')
  if (!knowledge.available) throw new Error('The search index is not available: use search_files')
  if (base) {
    const on = windowContext.project && samePath(base, windowContext.project) ? windowContext.knowledgeOn : (await projectCache.look(base)).searchIndex
    if (!on) throw new Error('The search index is turned off for this project: use search_files')
  } else if (!asked && !windowContext.project && !home) throw new Error(t('No project open'))
  const given = String(args.path || '').trim().replace(/\\/g, '/')
  // `others` (o il vecchio `references`): tutto ciò che sta fuori dal progetto, cioè gli altri progetti e le cartelle di riferimento.
  const wanted = String(args.scope || '').toLowerCase()
  const scope = wanted === 'project' ? 'project' : (wanted === 'others' || wanted === 'references') ? 'others' : 'all'
  // `workspace` (un agente esterno): non indicato = lo spazio di lavoro attivo; false = tutti i progetti; un nome = quello spazio. Il resto vale come nell'interfaccia.
  const { outside, seen } = await outsideFor(base, { everything: home, granted, workspace: args.workspace })
  const sourceOf = (item) => ({ key: knowledge.key(item.path), prefix: `@${item.name}`, item })
  let sources
  let folder = ''
  if (given.startsWith('@')) {
    const [name, ...rest] = given.slice(1).split('/')
    const found = outside.find((item) => item.name.toLowerCase() === name.toLowerCase())
    if (!found) throw new Error(`Reference folder or project "@${name}" not found: the root listing shows the available ones`)
    sources = [sourceOf(found)]
    folder = rest.filter(Boolean).join('/')
  } else {
    if (given && given !== '.' && given !== '/') {
      if (!base) throw new Error('A path of the project needs a project: use "@name/…" or leave the path out')
      if (windowContext.project && samePath(base, windowContext.project)) folder = path.relative(windowContext.project, resolveInProject(path.join(windowContext.project, given))).split(path.sep).join('/')
      else {
        const clean = path.posix.normalize(given).replace(/^\/+/, '')
        if (clean.startsWith('..')) throw new Error('The path is outside the project')
        folder = clean === '.' ? '' : clean
      }
    }
    const projectSource = base ? { key: knowledge.key(base), prefix: '', item: null } : null
    // Un percorso del progetto restringe la ricerca al progetto.
    sources = folder ? [projectSource] : [...(scope === 'others' || !projectSource ? [] : [projectSource]), ...(scope === 'project' ? [] : outside.map(sourceOf))]
  }
  if (!sources.length) throw new Error('There are no other projects or reference folders to search: use scope "project" or leave it out')
  // Con un'etichetta si cercano solo le cartelle segnate così, e solo nei progetti che ne hanno.
  const label = searchLabel(args.label)
  const rootOf = (source) => (source.item ? source.item.path : base)
  // I segni delle cartelle di ogni radice cercata; quelle non ancora lette (riferimenti, pagine web) si leggono ora.
  const unseen = sources.map(rootOf).filter((root) => !seen.has(pathKey(root)))
  for (const [key, value] of await lookAt(unseen)) seen.set(key, value)
  const marksOf = (source) => seen.get(pathKey(rootOf(source)))?.marks || []
  let include = null
  if (label) {
    const labelled = new Map(sources.map((source) => [source, labelledIn(marksOf(source), label)]))
    sources = sources.filter((source) => labelled.get(source).length)
    if (!sources.length) return { query, found: { mode: 'and', results: [] }, files: 0, outside, note: `No folder is marked "${label}" where you searched: search without label.` }
    include = Object.fromEntries(sources.map((source) => [source.key, labelled.get(source)]))
  }
  // Le cartelle escluse di ogni progetto cercato; la ricerca della Home è quella globale e le vede.
  const exclude = home ? {} : Object.fromEntries(sources.map((source) => [source.key, activeExclusions(excludedIn(marksOf(source)), folder)]))
  const [found, ...stats] = await Promise.all([
    knowledge.search(sources.map((source) => source.key), query, { include, exclude, folder, limit: Number(args.maxResults) || 10, semantic: semanticAvailable() && args.exact !== true, includeWeak: args.includeWeak === true, exact: args.exact === true }),
    ...sources.map((source) => knowledge.stats(source.key)),
  ])
  const prefixes = new Map(sources.map((source) => [source.key, source.prefix]))
  const bySource = new Map(sources.map((source) => [source.key, source]))
  found.results = found.results.map((entry) => ({ ...entry, source: bySource.get(entry.project), path: withPrefix(prefixes.get(entry.project) ?? '', entry.path), relative: entry.path }))
  // Le decisioni superate (nelle cartelle ADR di ciascun progetto) si segnalano e vanno in fondo, anche nella ricerca della Home.
  const decisions = new Map(sources.map((source) => [source.key, labelledIn(marksOf(source), 'adr')]))
  found.results = await withOutdated(found.results, (entry) => ({ root: entry.source && rootOf(entry.source), relative: entry.relative, folders: decisions.get(entry.project) || [] }))
  return { query, found, files: stats.reduce((total, item) => total + item.files, 0), outside, ...(label && !found.results.length ? { note: nothingLabelled(query, label) } : {}) }
}
async function searchKnowledgeTool(args = {}, readTool = 'read_file', context = {}) {
  const { query, found, files, note } = await runKnowledgeSearch(args, context)
  if (note) return note
  return formatKnowledgeResults(query, { ...found, results: found.results.map(({ source: _source, relative: _relative, ...entry }) => entry) }, { files }, readTool)
}
// Ricerca della Home: gli stessi passaggi che vedrebbe l'assistente, ma strutturati (con il progetto di ogni passaggio e il file da aprire).
// Sinonimi dai propri testi per una domanda: per ogni parola significativa (4+ lettere, non una parola funzionale), le parole del vocabolario dei progetti più vicine per
// significato (vedi knowledge-worker.cjs, operazione `synonyms`). Funziona solo con la ricerca per significato attiva e il vocabolario già vettorizzato; altrimenti [].
async function localSynonyms(query) {
  if (!knowledge.available || !semanticAvailable()) return []
  const fold = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const words = [...new Set((String(query).match(/\p{L}+/gu) || []).map(fold).filter((word) => word.length >= 4 && !STOPWORDS.has(word)))].slice(0, 6)
  if (!words.length) return []
  try {
    const found = await knowledge.synonyms(words)
    return [...new Set(found.flatMap((entry) => entry.near.map((item) => item.word)))].slice(0, 6)
  } catch { return [] }
}

// `onPartial(risposta)`: la ricerca arriva a stadi, con la stessa forma della risposta finale: prima la ricerca principale (senza aspettare i sinonimi), poi un aggiornamento
// per ogni sinonimo la cui ricerca finisce, con i risultati uniti fin lì. `cancelled()`: chi ha chiesto non la vuole più (ha cambiato la domanda): non si parte con altro lavoro.
async function searchProjectsForHome(args = {}, { onPartial = null, cancelled = () => false } = {}) {
  const maxResults = Math.min(30, Math.max(1, Number(args.maxResults) || 20))
  const query = String(args.query || '').trim()
  // `terms`: sinonimi e termini affini chiesti dall'interfaccia al modello linguistico; ognuno si cerca a parte (parole e significato) e i risultati si uniscono.
  // Ai sinonimi dell'IA (se ci sono) si aggiungono sempre quelli locali: le parole dei testi più vicine per significato a quelle cercate (`local: false` li esclude).
  // `exact` («Parole intere»): la frase scritta, parole intere, senza sinonimi né significato.
  const exact = args.exact === true
  // I sinonimi locali (vettori) partono insieme alla ricerca principale invece che prima: la ricerca per parole non deve aspettarli.
  const localPromise = args.local === false || exact ? Promise.resolve([]) : localSynonyms(query)
  // `includeWeak`: anche i passaggi che il filtro di pertinenza scarta ("meno pertinenti"), con `weak: true`, ordinati per pertinenza.
  const includeWeak = args.includeWeak === true
  // `workspace`: dove cerca la Home: non indicato = lo spazio di lavoro attivo; 'all' = tutti i progetti; un id = quello spazio (lo sceglie l'utente accanto al campo di ricerca).
  const workspace = typeof args.workspace === 'string' && args.workspace ? args.workspace : undefined
  // `label`: solo le cartelle segnate con quel tipo (la tendina accanto a quella degli spazi di lavoro).
  const label = searchLabel(args.label)
  const base = await runKnowledgeSearch({ query, maxResults, includeWeak, workspace, exact, label }, { home: true })
  const { found, files, outside } = base
  // Le pagine web salvate di un progetto (`@nome-web`) appartengono a quel progetto.
  const ownerOf = (item) => (item.web ? outside.find((other) => other.project && (item.name === `${other.name}-web` || item.name.startsWith(`${other.name}-web-`))) || null : item)
  const shape = (entries, term = query) => entries.flatMap((entry) => {
    const item = entry.source?.item
    const owner = item ? ownerOf(item) : null
    if (!item || !owner) return []
    return [{
      project: owner.path, projectName: owner.name, file: entry.relative, absolute: path.join(item.path, entry.relative),
      display: entry.path, heading: markTerms(entry.heading || '', term), startLine: entry.startLine, endLine: entry.endLine, snippet: markTerms(String(entry.snippet || '').replace(/\s+/g, ' ').trim(), term),
      // Perché compare: 'words' (contiene le parole), 'meaning' (solo per significato) o 'both'.
      via: entry.via || 'words',
      // Pertinenza 0-1 (da quanto il passaggio si stacca dagli altri per questa domanda) e punteggio z; assenti senza ricerca per significato.
      ...(entry.relevance !== undefined ? { relevance: Math.round(entry.relevance * 100) / 100 } : {}),
      ...(entry.z !== undefined ? { z: Math.round(entry.z * 10) / 10 } : {}),
      ...(entry.weak ? { weak: true } : {}),
      ...(entry.outdated ? { outdated: entry.outdated } : {}),
    }]
  })
  // Le parole scritte dall'utente trovate davvero (tutte, nel testo o nel titolo) sono la risposta più diretta: la loro pertinenza è alta (almeno 0,9) a prescindere dalla vicinanza di significato;
  // quella di un sinonimo, invece, viene scontata nell'unione (vedi search-merge.cjs).
  const exactly = (entries) => entries.map((entry) => (entry.relevance !== undefined && entry.via !== 'meaning' && found.mode !== 'or' && !found.partial ? { ...entry, relevance: Math.max(entry.relevance, 0.9) } : entry))
  let results = exactly(shape(found.results))
  let weakCount = found.weakCount || 0
  // `partial`: nessun passaggio contiene tutte le parole (si mostrano quelli che ne hanno qualcuna).
  const answer = (list, terms = [], localTerms = []) => ({ query, terms, localTerms: terms.filter((term) => localTerms.includes(term)), mode: found.mode, partial: found.mode === 'or' || Boolean(found.partial), weakCount, files, results: list })
  // Primo stadio: le parole cercate, subito.
  if (onPartial && !cancelled()) onPartial(answer(results))
  const localTerms = await localPromise
  const terms = exact ? [] : cleanTerms([...(Array.isArray(args.terms) ? args.terms : []), ...localTerms], query, 12)
  if (terms.length && !cancelled()) {
    // Una ricerca per sinonimo, tutte insieme: a ogni risposta si uniscono quelle arrivate (nell'ordine dei termini, come nella risposta finale) e si manda l'aggiornamento.
    const extra = new Array(terms.length)
    const merged = () => mergeSearches([{ term: query, original: true, results }, ...extra.filter(Boolean)], { limit: maxResults + 10 })
    await Promise.all(terms.map(async (term, index) => {
      try {
        const { found: termFound } = await runKnowledgeSearch({ query: term, maxResults: 10, includeWeak, workspace, label }, { home: true })
        weakCount += termFound.weakCount || 0
        extra[index] = { term, original: false, results: shape(termFound.results, term) }
      } catch { extra[index] = { term, original: false, results: [] } }
      if (onPartial && !cancelled()) onPartial(answer(merged(), terms, localTerms))
    }))
    results = merged()
  }
  return answer(results, terms, localTerms)
}
// Con `stream` (un id scelto da chi chiede) la ricerca manda gli stadi con `projects:search-partial`; `projects:search-cancel` la ferma. La risposta finale è sempre la stessa.
const activeSearches = new Map() // id → { cancelled }
ipcMain.handle('projects:search', async (event, args = {}) => {
  const id = typeof args.stream === 'string' ? args.stream.slice(0, 80) : ''
  const state = { cancelled: false }
  if (id) activeSearches.set(id, state)
  try {
    return await searchProjectsForHome(args, {
      onPartial: id ? (partial) => { events.toContents(event.sender, 'projects:search-partial', { id, partial }) } : null,
      cancelled: () => state.cancelled,
    })
  } finally {
    if (id) activeSearches.delete(id)
  }
})
// I tipi di cartella presenti dove cerca la Home, ognuno con quante cartelle lo hanno. Per il codice (`source`) la Home trova i documenti di quelle cartelle: il codice non è indicizzato.
ipcMain.handle('projects:search-labels', async (_event, args = {}) => {
  const workspace = typeof args.workspace === 'string' && args.workspace ? args.workspace : undefined
  const { outside, seen } = await outsideFor(null, { everything: true, workspace })
  const roots = outside.map((item) => item.path)
  for (const [key, value] of await lookAt(roots.filter((root) => !seen.has(pathKey(root))))) seen.set(key, value)
  return Object.fromEntries(LABELS.flatMap((label) => {
    const folders = new Set(roots.flatMap((root) => labelledIn(seen.get(pathKey(root))?.marks || [], label).map((folder) => path.resolve(root, folder))))
    return folders.size ? [[label, folders.size]] : []
  }))
})
ipcMain.on('projects:search-cancel', (_event, id) => { const state = activeSearches.get(String(id || '')); if (state) state.cancelled = true })

// Spazi di lavoro (workspace): le definizioni, quello attivo e i membri temporanei. Ogni modifica avvisa l'interfaccia (`workspaces:changed`).
function notifyWorkspaces() {
  events.broadcast('workspaces:changed')
}
const workspacesState = () => ({ active: workspacesStore.active(), workspaces: workspacesStore.list(), temporary: workspacesStore.temporary() })
const changesWorkspaces = (action) => (_event, ...args) => { const result = action(...args); notifyWorkspaces(); return result }
ipcMain.handle('workspaces:list', () => workspacesState())
ipcMain.handle('workspaces:create', changesWorkspaces((input = {}) => workspacesStore.create({ name: input.name, projects: Array.isArray(input.projects) ? input.projects.map(String) : [] })))
ipcMain.handle('workspaces:rename', changesWorkspaces((id, name) => workspacesStore.rename(String(id), name)))
ipcMain.handle('workspaces:set-members', changesWorkspaces((id, projects) => workspacesStore.setMembers(String(id), Array.isArray(projects) ? projects.map(String) : [])))
ipcMain.handle('workspaces:add-project', changesWorkspaces((id, project) => workspacesStore.addProject(String(id), String(project))))
ipcMain.handle('workspaces:remove-project', changesWorkspaces((id, project) => workspacesStore.removeProject(String(id), String(project))))
ipcMain.handle('workspaces:remove', changesWorkspaces((id) => workspacesStore.remove(String(id))))
ipcMain.handle('workspaces:set-active', changesWorkspaces((id) => workspacesStore.setActive(String(id))))
ipcMain.handle('workspaces:add-temporary', changesWorkspaces((project) => workspacesStore.addTemporary(String(project))))
ipcMain.handle('workspaces:dismiss-temporary', changesWorkspaces((project) => workspacesStore.dismissTemporary(String(project))))
ipcMain.handle('workspaces:adopt-temporary', changesWorkspaces((project) => workspacesStore.adoptTemporary(String(project))))
// Dati del grafo della Home: ogni progetto (con le sue opzioni) e le connessioni per affinità. I vettori medi si ricalcolano solo se l'indice del progetto è cambiato.
const centroidCache = new Map() // chiave → { signature, vector }
const provisionalCentroids = new Map() // chiave → { signature, embedded, vector }: medie di progetti con i vettori ancora a metà
// Sotto-progetti per progetto, scoperti senza bloccare il processo e ricordati per un minuto (il pulsante Aggiorna li rilegge): il grafo si chiede spesso
// (ritorno alla Home, indice che lavora) e scorrere ogni volta le cartelle di tutti i progetti, su un disco meccanico, costava secondi.
// `ownersNow`: senza aspettare, l'ultimo esito noto (o nessuno), e intanto la scansione parte se serve: per il grafo rapido.
function ownersNow(directory) {
  cachedOwners(directory)
  return ownersCache.get(knowledge.key(directory))?.value || []
}
// I sotto-progetti per il grafo: quelli ricordati nella cache, senza scorrere il disco, salvo per il progetto aperto, per uno mai visto e con Aggiorna.
function graphOwners(directory, { quick = false, refresh = false } = {}) {
  const known = projectCache.owners(directory)
  const open = Boolean(windowContext.project) && samePath(directory, windowContext.project)
  if (known && !refresh && !open) return known
  if (quick) return known || ownersNow(directory)
  return cachedOwners(directory, { force: refresh })
}
// Chi chiede mentre la scansione è in corso (il grafo rapido e quello completo partono insieme) ne attende l'esito invece di rifarla.
const ownersCache = new Map() // chiave → { at, running, found: Promise, value: ultimo esito noto }
const OWNERS_TTL = 60000
function cachedOwners(directory, { force = false } = {}) {
  const key = knowledge.key(directory)
  const known = ownersCache.get(key)
  if (known && (!force || known.running) && (known.running || Date.now() - known.at < OWNERS_TTL)) return known.found
  const entry = { at: Date.now(), running: true, found: null, value: known?.value || null }
  entry.found = projectCache.scanOwners(directory).catch(() => []).then((found) => { entry.at = Date.now(); entry.running = false; entry.value = found; return found })
  ownersCache.set(key, entry)
  return entry.found
}
// Statistiche di un progetto per il grafo: lette direttamente dal file dell'indice (millisecondi), altrimenti chieste al suo thread, dove aspettano in coda dietro
// le scansioni. Se la lettura diretta non riesce (indice appena creato, rifatto, di un'altra versione o occupato) si chiude e si riprova alla prossima.
let statsReader = null
async function projectStats(directory) {
  try {
    statsReader ||= createStatsReader(path.join(app.getPath('userData'), 'knowledge.db'))
    return statsReader.stats(knowledge.key(directory))
  } catch {
    try { statsReader?.close() } catch { /* già chiuso */ }
    statsReader = null
    return knowledge.stats(directory)
  }
}
app.on('will-quit', () => { try { statsReader?.close() } catch { /* già chiuso */ } statsReader = null })
// Una richiesta del grafo mentre la stessa finestra ne attende già una (all'apertura la Home ne fa due insieme) riceve la stessa risposta invece di rifare tutto.
const graphInFlight = new Map() // id della pagina + refresh → Promise
ipcMain.handle('projects:graph', (event, options = {}) => {
  const key = `${event.sender.id}:${options?.refresh === true}:${options?.quick === true}`
  if (graphInFlight.has(key)) return graphInFlight.get(key)
  const job = projectGraph(options).finally(() => graphInFlight.delete(key))
  graphInFlight.set(key, job)
  return job
})
async function projectGraph(options = {}) {
  // Il grafo mostra i progetti dello spazio di lavoro attivo (e i membri temporanei, segnati dall'interfaccia).
  const temporaryMembers = workspacesStore.temporary()
  // Lo spazio di lavoro di questi dati: l'interfaccia dà a ogni spazio la sua disposizione delle bolle.
  const workspace = workspacesStore.active()
  // Aggiorna: nome, icona e opzioni si rileggono dai progetti, senza bloccare il processo.
  if (options?.refresh === true) await Promise.all(projectsStore.list().flatMap((item) => [item.path, ...(projectCache.owners(item.path) || [])]).map((directory) => projectCache.refresh(directory).catch(() => {})))
  // Il grafo completo aspetta i progetti mai letti; quello rapido li disegna con il nome della cartella.
  if (options?.quick !== true) await Promise.all(projectsStore.list().map((item) => projectCache.ready(item.path).catch(() => {})))
  const list = workspacesStore.visibleProjects(projectsStore.list(), { temporary: true }).filter((item) => item && item.path)
  const device = semanticAllowed() ? activeDevice() : null
  const model = device ? semanticPacks[device].id : ''
  const nodes = []
  // Le statistiche si chiedono all'indice tutte insieme (l'ordine dei nodi resta quello dell'elenco): una alla volta, ognuna aspettava il suo turno dietro le scansioni.
  nodes.push(...await Promise.all(list.map(async (item) => {
    const base = { path: item.path, name: item.name, missing: Boolean(item.missing), openedAt: item.openedAt || null, ...(temporaryMembers.some((known) => samePath(known, item.path)) ? { temporary: true } : {}) }
    if (item.missing) return { ...base, indexed: false, shared: false, files: 0, chunks: 0, updatedAt: null }
    const { searchIndex: indexed, shared } = projectCache.entry(item.path)
    let stats = { files: 0, chunks: 0, updatedAt: null }
    if (indexed && knowledge.available) { try { stats = await projectStats(item.path) } catch { /* senza statistiche il progetto resta senza linee */ } }
    return { ...base, indexed, shared, files: stats.files, chunks: stats.chunks, updatedAt: stats.updatedAt }
  })))
  // I sotto-progetti (cartelle con una `.ow` propria) dei progetti dell'elenco compaiono come satelliti anche se non sono mai stati aperti come progetti indipendenti.
  // Non si indicizzano per conto loro: il loro contenuto è già nell'indice del progetto che li contiene.
  for (const owner of [...nodes]) {
    if (owner.missing) continue
    // Il grafo rapido non aspetta la scansione (secondi su un disco meccanico): i sotto-progetti non ancora noti arrivano con il grafo completo.
    const found = await graphOwners(owner.path, { quick: options?.quick === true, refresh: options?.refresh === true })
    for (const directory of found) {
      if (nodes.some((node) => samePath(node.path, directory))) continue
      nodes.push({ path: directory, name: path.basename(directory), missing: false, openedAt: null, ...(owner.temporary ? { temporary: true } : {}), indexed: false, shared: false, files: 0, chunks: 0, updatedAt: null })
    }
  }
  // Un progetto che condivide e ha l'indice acceso ma nessun passaggio (appena aggiunto): si indicizza (non più spesso di ogni due minuti), senza aspettare l'apertura.
  // `options.refresh` (il pulsante Aggiorna della Home): tutti i progetti con l'indice acceso si riallineano ai file, aperti o no. Altrimenti solo quelli senza ancora
  // alcun passaggio (appena aggiunti) ogni due minuti e gli altri ogni dieci.
  const force = options?.refresh === true
  const live = nodes.filter((node) => node.indexed && !node.missing)
  syncProjects(live.filter((node) => node.chunks === 0).map((node) => node.path), { force, every: 120000 })
  syncProjects(live.filter((node) => node.chunks > 0).map((node) => node.path), { force })
  // Un sotto-progetto sta dentro la cartella di un altro progetto dell'elenco: `parent` è quello più vicino (il più interno), altrimenti null. Nel grafo è un satellite del padre.
  const parents = parentProjects(nodes, { isSameOrInside, samePath })
  for (const node of nodes) node.parent = parents.get(node.path) || null
  // `quick`: solo le bolle, senza le linee di affinità, che chiedono i vettori medi dei progetti (all'avvio, con l'indice occupato, anche diversi secondi).
  // La Home lo chiede per primo, così le bolle compaiono subito, e subito dopo chiede il grafo completo; `partial` dice che le linee mancano perché non sono state chieste.
  if (options?.quick === true) {
    for (const node of nodes) node.pendingVectors = false
    return { nodes, edges: [], approximate: false, busy: knowledge.available && knowledge.syncing, semantic: false, workspace, partial: true }
  }
  // I vettori si calcolano per i progetti dell'elenco corrente: se è cambiato dall'ultima configurazione, si riconfigura.
  if (knowledge.available && semanticAvailable()) {
    const wanted = semanticTargets().map((item) => knowledge.key(item)).sort().join('|')
    if (wanted && wanted !== semanticSignature) await configureSemantic()
  }
  const sharing = nodes.filter((node) => node.shared && node.chunks > 0)
  let vectors = new Map()
  let pending = new Set()
  if (model && knowledge.available && sharing.length > 1) {
    try {
      ({ vectors, pending } = await collectVectors({
        nodes: sharing, model, cache: centroidCache, provisional: provisionalCentroids, key: (directory) => knowledge.key(directory),
        centroids: (paths) => knowledge.centroids(paths),
        status: async (directory) => { try { return await knowledge.semanticStatus([directory]) } catch { return null } },
      }))
    } catch (error) { console.error('Vettori medi dei progetti non calcolati:', error.message) }
  }
  for (const node of nodes) node.pendingVectors = pending.has(node.path)
  let edges = []
  let approximate = false
  if (vectors.size > 1) edges = affinityEdges(sharing.filter((node) => vectors.has(node.path)).map((node) => ({ id: node.path, vector: vectors.get(node.path) })))
  else if (sharing.length > 1) { edges = uniformEdges(sharing.map((node) => node.path)); approximate = true }
  // `busy`: l'indice sta ancora lavorando (scansione o vettori): l'interfaccia riguarda il grafo finché non ha finito.
  // Un satellite si lega solo al padre: niente sinapsi di affinità da o verso i sotto-progetti.
  const satellites = new Set(nodes.filter((node) => node.parent).map((node) => node.path))
  edges = edges.filter((edge) => !satellites.has(edge.a) && !satellites.has(edge.b))
  const busy = pending.size > 0 || (knowledge.available && knowledge.syncing)
  return { nodes, edges, approximate, busy, semantic: vectors.size > 1, workspace }
}
ipcMain.handle('tools:search-knowledge', (_event, args) => searchKnowledgeTool(args))
// Gli strumenti di lettura valgono anche per le cartelle di riferimento: un percorso `@sigla/…` si legge dentro quella cartella (e solo lì).
// `@sigla/…` → la radice: un riferimento, oppure un altro progetto che condivide la sua conoscenza.
async function outsideRoot(given) {
  try { return referencesStore.resolve(given) } catch (error) {
    const [name, ...rest] = String(given || '').slice(1).replace(/\\/g, '/').split('/')
    const outside = (await outsideNow()).outside.find((item) => item.name.toLowerCase() === name.toLowerCase())
    if (!outside) throw error
    return { name: outside.name, root: outside.path, relative: rest.filter(Boolean).join('/') }
  }
}
// Un percorso assoluto fuori dal progetto (per esempio un file che un servizio MCP ha esportato dove ha potuto, non dove l'assistente aveva chiesto):
// se è dentro un riferimento già collegato si legge come `@sigla/…`; altrimenti l'utente deve approvarlo, in via provvisoria. Approvato, la cartella
// entra tra i riferimenti (sola lettura, con l'etichetta «provvisorio») e ci resta finché il progetto è aperto, o finché l'utente non la tiene.
// Risposta: il percorso da usare (`@sigla/…`), oppure quello dato se non c'è nulla da fare.
const pendingOutside = new Map()
async function approveOutsidePath(given) {
  const value = String(given || '').trim()
  if (!windowContext.project || !value || value.startsWith('@') || !path.isAbsolute(value)) return value
  const absolute = path.resolve(value)
  if (isSameOrInside(windowContext.project, absolute) || linksStore.has(value) || linksStore.has(absolute)) return value
  const covering = (await outsideNow()).outside.find((item) => isSameOrInside(item.path, absolute))
  const asReference = (item) => `@${item.name}${isSameOrInside(item.path, absolute) && !samePath(item.path, absolute) ? `/${path.relative(item.path, absolute).split(path.sep).join('/')}` : ''}`
  if (covering) return asReference(covering)
  if (!fsSync.existsSync(absolute)) throw new Error(t('File not found: {path}', { path: absolute }))
  const directory = fsSync.statSync(absolute).isDirectory() ? absolute : path.dirname(absolute)
  const key = directory.toLowerCase()
  if (!pendingOutside.has(key)) {
    pendingOutside.set(key, (async () => {
      const allowed = await confirmInApp({
        message: t('Let the assistant read this folder?'),
        detail: `${directory}\n\n${t('The assistant asked for a path outside the project. If you allow it, the folder is added to the references (read-only) as provisional: it is removed when the project is closed, unless you keep it.')}`,
        confirmLabel: t('Allow'),
      })
      if (!allowed) throw new Error(t('The user did not allow reading {path}. Do not ask again unless the user does.', { path: directory }))
      const added = referencesStore.add(directory, { provisional: true })
      startKnowledge()
      // L'elenco dei riferimenti (nel file explorer) si aggiorna da sé.
      events.toProject(windowContext.project, 'workspace:changed', [])
      return added.find((item) => samePath(item.path, directory))
    })().finally(() => pendingOutside.delete(key)))
  }
  const reference = await pendingOutside.get(key)
  if (!reference) throw new Error(t('This path is not accessible'))
  return asReference(reference)
}
async function toolsFor(given) {
  const wanted = await approveOutsidePath(given)
  const reference = windowContext.project ? await outsideRoot(wanted) : null
  if (!reference) return { tools: projectTools, relative: wanted, prefix: '' }
  return { tools: createProjectTools({ getProjectPath: () => reference.root, readDocument: (filePath) => readDocument(filePath) }), relative: reference.relative, prefix: `@${reference.name}` }
}
const withPrefix = (prefix, relative) => (prefix ? (relative && relative !== '.' ? `${prefix}/${relative}` : `${prefix}/`) : relative)

ipcMain.handle('tools:list-directory', async (_event, relativePath, options = {}) => {
  const { tools, relative, prefix } = await toolsFor(relativePath)
  const result = await tools.listDirectory(relative, { sort: options?.sort === 'date' ? 'date' : 'name' })
  if (prefix) result.path = withPrefix(prefix, result.path)
  else {
    // Immagini con una descrizione salvata (describe_image): l'assistente, anche in un'altra chat, sa che può leggerla.
    for (const entry of result.entries) {
      if (entry.type !== 'file' || !/\.(png|jpe?g|gif|webp|bmp)$/i.test(entry.name)) continue
      try { if (fsSync.existsSync(imageDescriptionFile(result.path === '.' ? entry.name : `${result.path}/${entry.name}`))) entry.described = true } catch { /* nome non valido */ }
    }
  }
  if (!prefix && result.path === '.') { result.linked = linksStore.list(); const linked = referencesStore.list(); result.references = [...linked, ...(await outsideNow()).outside.filter((item) => !linked.some((reference) => reference.name === item.name)).map((item) => ({ name: item.name, path: item.path, ...(item.project ? { project: true } : {}), ...(item.web ? { web: true } : {}) }))] }
  return result
})
ipcMain.handle('tools:read-file', async (_event, { path: relativePath, offset, limit, startLine, endLine } = {}) => {
  const { tools, relative, prefix } = await toolsFor(relativePath)
  const result = await tools.readFile(relative, { offset, limit, startLine, endLine, absolute: !prefix && linksStore.has(relativePath) })
  if (prefix) result.path = withPrefix(prefix, result.path)
  return result
})
ipcMain.handle('ai:capabilities', (_event, model, provider) => aiProviders.getCapabilities(model, provider))
ipcMain.handle('images:fetch', (_event, url) => images.fetchImage(String(url)))
ipcMain.handle('images:read-file', async (_event, relativePath) => { const { tools, relative } = await toolsFor(relativePath); return images.prepareBuffer(await tools.readImage(relative)) })
// Descrizione di un'immagine del progetto, salvata dall'assistente in .ow/image-descriptions/ (un file .md per immagine) e riletta al posto
// dell'immagine: evita di riguardarla ogni volta. L'utente può modificarla o cancellarla a mano.
function imageDescriptionFile(relativePath) {
  if (!windowContext.project) throw new Error(t('No project open'))
  const relative = String(relativePath || '').replace(/[\\]/g, '/').replace(/^\/+/, '')
  if (!relative || relative.split('/').some((part) => part === '..' || part === '.ow')) throw new Error(t('Invalid name'))
  return path.join(owDir(windowContext.project), 'image-descriptions', `${relative.replace(/\//g, '__')}.md`)
}
ipcMain.handle('images:read-description', async (_event, relativePath) => fs.readFile(imageDescriptionFile(relativePath), 'utf8').catch(() => null))
ipcMain.handle('images:write-description', async (_event, relativePath, description) => {
  const target = imageDescriptionFile(relativePath)
  await fs.mkdir(path.dirname(target), { recursive: true })
  writeFileAtomic(target, String(description ?? '').trim().slice(0, 20000))
})
// Schermate: solo la finestra dell'app o le sue schede browser (webview), mai altro.
ipcMain.handle('images:capture-page', async (_event, rect) => {
  const area = { x: Math.max(0, Math.round(rect.x)), y: Math.max(0, Math.round(rect.y)), width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) }
  return images.prepareImage(await currentWindow().webContents.capturePage(area))
})
// `region` (facoltativo, il "Riquadro" tracciato dall'utente): { rect, viewport } con il rettangolo e la dimensione dell'area della pagina, in pixel dell'interfaccia.
// Si fotografa la pagina intera e si ritaglia qui: l'immagine ha i pixel fisici (con la scala dello schermo al 125% o 150% è più grande dell'area), quindi il rettangolo si scala.
ipcMain.handle('images:capture-webview', async (_event, contentsId, region) => {
  const contents = webContents.fromId(Number(contentsId))
  if (!contents || contents.getType() !== 'webview' || contents.hostWebContents !== currentWindow()?.webContents) throw new Error(t('Invalid browser tab'))
  // Una pagina che non si disegna (scheda fuori schermo) non risponderebbe mai: dopo un po' la cattura fallisce, e chi la chiede può riprovare.
  const image = await withTimeout(contents.capturePage(), 10_000).catch((error) => { throw error.timeout ? new Error('The page did not produce an image in time') : error })
  if (!region?.rect || !region?.viewport?.width) return images.prepareImage(image)
  const size = image.getSize()
  const scale = size.width / Number(region.viewport.width)
  const left = Math.min(Math.max(0, Math.round(Number(region.rect.x) * scale)), size.width - 1)
  const top = Math.min(Math.max(0, Math.round(Number(region.rect.y) * scale)), size.height - 1)
  const width = Math.max(1, Math.min(Math.round(Number(region.rect.width) * scale), size.width - left))
  const height = Math.max(1, Math.min(Math.round(Number(region.rect.height) * scale), size.height - top))
  return images.prepareImage(image.crop({ x: left, y: top, width, height }))
})
// Schermata di un elemento della pagina (selettore CSS), per intero anche oltre l'area visibile: con `body` tutta la pagina, in più immagini se è alta (page-capture.cjs).
ipcMain.handle('images:capture-element', async (_event, contentsId, selector) => {
  const contents = webContents.fromId(Number(contentsId))
  if (!contents || contents.getType() !== 'webview' || contents.hostWebContents !== currentWindow()?.webContents) throw new Error(t('Invalid browser tab'))
  return captureElement(contents, selector, { prepare: images.prepareImage, createFromBitmap: (buffer, size) => nativeImage.createFromBitmap(buffer, size) })
})
// Un agente MCP chiede di leggere o fotografare la scheda web che l'utente ha in primo piano mentre l'Isolamento web è acceso: lo si chiede all'utente,
// con il titolo e l'indirizzo della pagina. Risponde 'once', 'page' (questo indirizzo), 'domain' (questo host; solo se `domain` è dato) o 'no': il renderer salva
// i permessi per pagina e per dominio (src/lib/agentTabAccess.js).
// Se l'utente non risponde entro CONSENT_TIMEOUT_MS il dialogo si chiude da solo e la risposta è 'timeout': il ponte MCP smette di aspettare dopo 120 secondi,
// e un dialogo rimasto aperto oltre quel limite chiederebbe un consenso che nessuno userebbe più.
const CONSENT_TIMEOUT_MS = 90_000
ipcMain.handle('browser:confirm-agent-access', async (event, { title = '', url = '', domain = '', action = 'read' } = {}) => {
  const owner = BrowserWindow.fromWebContents(event.sender) || currentWindow()
  if (owner && !owner.isFocused()) owner.flashFrame(true)
  const name = String(title).slice(0, 200)
  const host = String(domain).slice(0, 253)
  const answers = host ? ['once', 'page', 'domain', 'no'] : ['once', 'page', 'no']
  const expiry = new AbortController()
  const timer = setTimeout(() => expiry.abort(), CONSENT_TIMEOUT_MS)
  const { response } = await dialog.showMessageBox(owner, {
    type: 'question',
    buttons: answers.map((answer) => ({ once: t('Allow'), page: t('Allow for this page'), domain: t('Always allow on {domain}', { domain: host }), no: t("Don't allow") })[answer]),
    defaultId: answers.length - 1,
    cancelId: answers.length - 1,
    title: t('Agent access to your tab'),
    message: action === 'screenshot' ? t('Allow an external agent to take a screenshot of your tab “{title}”?', { title: name }) : t('Allow an external agent to read your tab “{title}”?', { title: name }),
    detail: `${String(url).slice(0, 500)}\n\n${t('Web isolation is on, so the agents normally work in a separate session. This tab uses your own session: the agent will see what the page shows you, including what you see while signed in.')}\n\n${t('The pages and domains you always allow are remembered: you can remove them in Settings > Permissions.')}`,
    noLink: true,
    signal: expiry.signal,
  })
  clearTimeout(timer)
  if (owner) owner.flashFrame(false)
  if (expiry.signal.aborted) return 'timeout'
  return answers[response] || 'no'
})
// Le pagine del browser integrato seguono il tema del sistema operativo, non quello dell'app: con l'app in tema chiaro e il sistema scuro una pagina "scura" mostrava
// testo chiaro su fondo bianco. Qui si fa sì che dichiarino lo stesso tema dell'app (prefers-color-scheme).
ipcMain.handle('browser:set-color-scheme', async (_event, { contentsId, dark } = {}) => {
  const contents = webContents.fromId(Number(contentsId))
  if (!contents || contents.getType() !== 'webview' || contents.hostWebContents !== currentWindow()?.webContents) return false
  try {
    if (!contents.debugger.isAttached()) contents.debugger.attach('1.3')
    await contents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] })
    return true
  } catch (error) {
    console.warn('Tema della pagina non applicato:', error.message)
    return false
  }
})
// Navigazioni comandate dall'assistente o da un agente: mentre durano, la scheda non può raggiungere la rete locale o privata, né aprendo l'indirizzo né seguendo un
// reindirizzamento, né con un nome che il DNS risolve in un indirizzo privato (vedi private-address.mjs). Le pagine che l'utente apre da sé non sono toccate.
const guardedBrowsers = new Set()
const guardedSessions = new WeakSet()
const privateAddress = () => import(pathToFileURL(path.join(__dirname, 'private-address.mjs')).href)
async function isPublicDestination(rawUrl) {
  const { isPrivateHost, isPrivateAddress } = await privateAddress()
  let url
  try { url = new URL(rawUrl) } catch { return false }
  if (!/^https?:$/.test(url.protocol) || isPrivateHost(url.hostname)) return false
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isPrivateAddress(host)) return false
  try {
    const found = await require('node:dns').promises.lookup(host, { all: true })
    return found.every((entry) => !isPrivateAddress(entry.address))
  } catch { return true } // non si risolve: la pagina non si caricherebbe comunque
}
function guardSession(contents) {
  if (guardedSessions.has(contents.session)) return
  guardedSessions.add(contents.session)
  contents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    if (!guardedBrowsers.has(details.webContentsId) || !['mainFrame', 'subFrame'].includes(details.resourceType)) { callback({}); return }
    isPublicDestination(details.url).then((allowed) => callback({ cancel: !allowed }), () => callback({ cancel: true }))
  })
}
ipcMain.handle('browser:guard-agent', (_event, { contentsId, on } = {}) => {
  const contents = webContents.fromId(Number(contentsId))
  if (!contents || contents.getType() !== 'webview' || contents.hostWebContents !== currentWindow()?.webContents) return false
  if (on) { guardSession(contents); guardedBrowsers.add(contents.id) } else guardedBrowsers.delete(contents.id)
  return true
})
// Schermata della scheda del browser, a piena risoluzione, salvata come PNG in <progetto>/screenshots/. Restituisce il percorso del file.
ipcMain.handle('browser:save-screenshot', async (_event, { contentsId, title } = {}) => {
  if (!windowContext.project) throw new Error(t('Open a project folder to save screenshots'))
  const contents = webContents.fromId(Number(contentsId))
  if (!contents || contents.getType() !== 'webview' || contents.hostWebContents !== currentWindow()?.webContents) throw new Error(t('Invalid browser tab'))
  const image = await contents.capturePage()
  if (image.isEmpty()) throw new Error(t('Empty image or unsupported format'))
  const directory = path.join(windowContext.project, 'screenshots')
  await fs.mkdir(directory, { recursive: true })
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const label = String(title || '').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'screenshot'
  let target = path.join(directory, `${label}-${stamp}.png`)
  for (let counter = 2; fsSync.existsSync(target); counter += 1) target = path.join(directory, `${label}-${stamp}-${counter}.png`)
  await fs.writeFile(target, image.toPNG())
  return target
})
// Immagine della chat (per esempio un Riquadro del browser): copiata negli appunti come immagine, o salvata in un file scelto dall'utente
// (si propone la cartella screenshots del progetto). Il contenuto arriva in base64.
const imageBuffer = (data) => {
  const buffer = Buffer.from(String(data || ''), 'base64')
  if (!buffer.length || buffer.length > 40 * 1024 * 1024) throw new Error(t('Empty image or unsupported format'))
  return buffer
}
ipcMain.handle('images:copy', (_event, { data } = {}) => {
  const image = nativeImage.createFromBuffer(imageBuffer(data))
  if (image.isEmpty()) throw new Error(t('Empty image or unsupported format'))
  clipboard.writeImage(image)
  return true
})
ipcMain.handle('images:save', async (_event, { data, mime, label } = {}) => {
  const buffer = imageBuffer(data)
  const extension = mime === 'image/jpeg' ? 'jpg' : 'png'
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const name = String(label || '').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'image'
  const screenshots = windowContext.project ? path.join(windowContext.project, 'screenshots') : null
  const directory = screenshots && fsSync.existsSync(screenshots) ? screenshots : windowContext.project || app.getPath('pictures')
  const result = await dialog.showSaveDialog(currentWindow(), {
    defaultPath: path.join(directory, `${name}-${stamp}.${extension}`),
    filters: [{ name: extension === 'jpg' ? 'JPEG' : 'PNG', extensions: [extension] }],
  })
  if (result.canceled || !result.filePath) return null
  await fs.writeFile(result.filePath, buffer)
  return result.filePath
})
// Menu contestuale del browser: azioni sulla pagina (modifica del testo, copia di un'immagine) e immagini della pagina, salvate nel progetto o allegate alla chat.
const webviewOf = (contentsId) => {
  const contents = webContents.fromId(Number(contentsId))
  if (!contents || contents.getType() !== 'webview' || contents.hostWebContents !== currentWindow()?.webContents) throw new Error(t('Invalid browser tab'))
  return contents
}
ipcMain.handle('browser:context-action', (_event, { contentsId, action, x, y } = {}) => {
  const contents = webviewOf(contentsId)
  contents.focus()
  if (action === 'copy') contents.copy()
  else if (action === 'cut') contents.cut()
  else if (action === 'paste') contents.paste()
  else if (action === 'selectAll') contents.selectAll()
  else if (action === 'copyImage') contents.copyImageAt(Math.round(Number(x) || 0), Math.round(Number(y) || 0))
  else throw new Error(`Unknown action ${action}`)
  return true
})
const MAX_BROWSER_IMAGE_BYTES = 40 * 1024 * 1024
const IMAGE_EXTENSIONS_BY_MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/avif': 'avif', 'image/x-icon': 'ico' }
// I byte di un'immagine della pagina: dall'indirizzo (con i cookie della scheda), da un data: URL o, per un blob:, dalla pagina stessa.
async function pageImageBytes(contents, address) {
  const url = String(address || '')
  const fromDataUrl = (value) => {
    const match = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(value)
    if (!match) throw new Error(t('Empty image or unsupported format'))
    const buffer = /;base64/i.test(match[2]) ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]), 'utf8')
    return { buffer, mime: (match[1] || 'image/png').toLowerCase() }
  }
  let result
  if (/^data:/i.test(url)) result = fromDataUrl(url)
  else if (/^blob:/i.test(url)) {
    const dataUrl = await contents.executeJavaScript(`(async () => { const blob = await (await fetch(${JSON.stringify(url)})).blob(); return await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob) }) })()`)
    result = fromDataUrl(String(dataUrl))
  } else if (/^https?:/i.test(url)) {
    const response = await contents.session.fetch(url, { headers: { Referer: contents.getURL() } })
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`.trim())
    const mime = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (mime && !mime.startsWith('image/')) throw new Error(t('Empty image or unsupported format'))
    result = { buffer: Buffer.from(await response.arrayBuffer()), mime: mime || 'image/png' }
  } else throw new Error(t('Empty image or unsupported format'))
  if (!result.buffer.length || result.buffer.length > MAX_BROWSER_IMAGE_BYTES) throw new Error(t('Empty image or unsupported format'))
  return result
}
// «Salva» dal tasto destro su un'immagine: scaricata nella cartella images/ del progetto, col nome che aveva (senza sovrascrivere). Restituisce il percorso.
ipcMain.handle('browser:save-image', async (_event, { contentsId, url } = {}) => {
  if (!windowContext.project) throw new Error(t('Open a project folder to save images'))
  const contents = webviewOf(contentsId)
  const { buffer, mime } = await pageImageBytes(contents, url)
  let stem = ''
  let extension = IMAGE_EXTENSIONS_BY_MIME[mime] || ''
  try {
    const name = decodeURIComponent(path.basename(new URL(String(url)).pathname))
    const parsed = path.parse(name)
    stem = parsed.name
    if (!extension) extension = parsed.ext.replace('.', '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)
  } catch { /* data: o blob: senza nome */ }
  stem = stem.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|-+$/g, '').slice(0, 60) || `image-${new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}`
  const directory = path.join(windowContext.project, 'images')
  await fs.mkdir(directory, { recursive: true })
  let target = path.join(directory, `${stem}.${extension || 'png'}`)
  for (let counter = 2; fsSync.existsSync(target); counter += 1) target = path.join(directory, `${stem}-${counter}.${extension || 'png'}`)
  await fs.writeFile(target, buffer)
  return target
})
// «Chiedi all'assistente» su un'immagine: la stessa immagine, normalizzata come ogni allegato della chat.
// Un SVG non lo decodifica Electron (nativeImage): torna com'è e lo rasterizza l'interfaccia (src/lib/svgRaster.js) prima di allegarlo.
ipcMain.handle('browser:fetch-image', async (_event, { contentsId, url } = {}) => {
  const { buffer, mime } = await pageImageBytes(webviewOf(contentsId), url)
  if (mime === 'image/svg+xml') return { svg: buffer.toString('base64') }
  return images.prepareBuffer(buffer)
})
ipcMain.handle('browser-history:list', (_event, { agent } = {}) => historyFor(agent === true).list())
ipcMain.handle('browser-history:add', (_event, { agent, ...entry } = {}) => historyFor(agent === true).add(entry))
ipcMain.handle('browser-history:remove', (_event, url, { agent } = {}) => historyFor(agent === true).remove(url))
ipcMain.handle('browser-history:clear', (_event, { agent } = {}) => historyFor(agent === true).clear())
ipcMain.handle('chat:save-attachment', (_event, attachment) => chatStore.saveAttachment(attachment || {}))
ipcMain.handle('chat:get-attachment', (_event, id) => chatStore.getAttachment(id))
// File allegati dall'utente in chat (scelti col dialogo o trascinati, anche fuori dal progetto): solo immagini e PDF,
// che il modello legge in modo nativo. Le immagini vengono normalizzate (ridimensionate, PNG o JPEG).
const CHAT_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']
const MAX_CHAT_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_CHAT_PDF_BYTES = 20 * 1024 * 1024
async function readChatAttachment(filePath) {
  const absolute = path.resolve(String(filePath || ''))
  const name = path.basename(absolute)
  const extension = path.extname(absolute).slice(1).toLowerCase()
  const isPdf = extension === 'pdf'
  if (!isPdf && !CHAT_IMAGE_EXTENSIONS.includes(extension)) throw new Error(t('{name}: only images and PDF files can be attached', { name }))
  const stat = await fs.stat(absolute)
  if (!stat.isFile()) throw new Error(t('{name}: only images and PDF files can be attached', { name }))
  const limit = isPdf ? MAX_CHAT_PDF_BYTES : MAX_CHAT_IMAGE_BYTES
  if (stat.size > limit) throw new Error(t('{name} is too large (max {size} MB)', { name, size: Math.round(limit / 1024 / 1024) }))
  const buffer = await fs.readFile(absolute)
  if (isPdf) {
    if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(t('{name} is not a valid PDF file', { name }))
    return { kind: 'pdf', mime: 'application/pdf', data: buffer.toString('base64'), label: name, size: buffer.length }
  }
  // Formati che Electron non decodifica (es. WebP, GIF): il renderer li converte in PNG e li ripassa da `chat:prepare-image`.
  try {
    return { kind: 'image', ...images.prepareBuffer(buffer), label: name, size: buffer.length }
  } catch {
    return { kind: 'raw-image', mime: `image/${extension === 'jpg' ? 'jpeg' : extension}`, data: buffer.toString('base64'), label: name, size: buffer.length }
  }
}
ipcMain.handle('chat:pick-attachments', async (_event, { images: allowImages = false, pdf = false } = {}) => {
  const extensions = [...(allowImages ? CHAT_IMAGE_EXTENSIONS : []), ...(pdf ? ['pdf'] : [])]
  if (!extensions.length) return []
  const result = await openDialog({ kind: 'attachment', defaultPath: windowContext.project || undefined, properties: ['openFile', 'multiSelections'], filters: [{ name: t('Attachments'), extensions }] })
  return result.canceled ? [] : result.filePaths
})
ipcMain.handle('chat:read-attachment', (_event, filePath) => readChatAttachment(filePath))
// Immagine incollata o convertita dal renderer (base64): stessa normalizzazione delle altre.
ipcMain.handle('chat:prepare-image', (_event, { data } = {}) => {
  const buffer = Buffer.from(String(data || ''), 'base64')
  if (!buffer.length) throw new Error(t('Empty image or unsupported format'))
  if (buffer.length > MAX_CHAT_IMAGE_BYTES) throw new Error(t('Image too large'))
  return images.prepareBuffer(buffer)
})
ipcMain.handle('notes:list', (_event, filePath) => notesStore.list(filePath))
ipcMain.handle('notes:list-all', () => notesStore.listAll())
ipcMain.handle('notes:add', (_event, { filePath, note }) => notesStore.add(filePath, note))
ipcMain.handle('notes:update', (_event, { filePath, id, changes }) => notesStore.update(filePath, id, changes))
ipcMain.handle('notes:delete', (_event, { filePath, id }) => notesStore.remove(filePath, id))
ipcMain.handle('bookmarks:list', (_event, filePath) => bookmarksStore.list(filePath))
ipcMain.handle('bookmarks:list-all', () => bookmarksStore.listAll())
ipcMain.handle('bookmarks:add', (_event, { filePath, bookmark }) => bookmarksStore.add(filePath, bookmark))
ipcMain.handle('bookmarks:update', (_event, { filePath, id, changes }) => bookmarksStore.update(filePath, id, changes))
ipcMain.handle('bookmarks:delete', (_event, { filePath, id }) => bookmarksStore.remove(filePath, id))
ipcMain.handle('chat:list', () => chatStore.list())
ipcMain.handle('chat:get', (_event, id) => chatStore.get(id))
// Stato di sessione della conversazione (`.ow/chat/<id>.state.md`, ADR 0008): lo scrive il compattatore del pannello, l'utente può aprirlo e correggerlo.
ipcMain.handle('chat:get-state', (_event, id) => chatStore.getState(id))
ipcMain.handle('chat:set-state', (_event, id, markdown) => chatStore.setState(id, markdown))
// Ogni modifica a una conversazione (messaggi, coda, titolo) si dice alle altre finestre dello stesso progetto, che la rileggono; chi l'ha fatta no.
const announceChat = (event, id, kind, extra = {}) => chatRuns.changed({ sender: event.sender, project: windowContext.project, conversationId: String(id || ''), kind, ...extra })
ipcMain.handle('chat:create', async (event, conversation) => { const saved = await chatStore.create(conversation || {}); announceChat(event, saved?.id, 'content'); return saved })
ipcMain.handle('chat:save', async (event, conversation) => { const saved = await chatStore.save(conversation); announceChat(event, saved?.id || conversation?.id, 'content'); return saved })
// La coda si riscrive per intero, e chi ha una copia vecchia non deve far riapparire una voce che un'altra finestra ha già consumato: si scartano quelle già prese.
ipcMain.handle('chat:set-queue', async (event, { id, queue } = {}) => {
  const conversationId = String(id || '')
  const project = windowContext.project
  const current = (Array.isArray(queue) ? queue : []).filter((item) => !chatRuns.wasConsumed({ project, conversationId, itemId: String(item?.id || '') }))
  const saved = await chatStore.setQueue(conversationId, current)
  announceChat(event, id, 'queue', { queue: saved })
  return saved
})
// Consumare voci della coda (per inviarle): le dà a chi le chiede per primo, a nessun altro. → le voci davvero prese. Due finestre che spediscono la stessa voce nello
// stesso istante (una perché il lavoro è finito e parte da sola, l'altra con «Invia ora») la manderebbero due volte.
ipcMain.handle('chat:take-queue', async (event, { id, ids } = {}) => {
  const conversationId = String(id || '')
  const project = windowContext.project
  let queue = []
  try { queue = (await chatStore.get(conversationId)).queue || [] } catch { return [] }
  const wanted = new Set((Array.isArray(ids) ? ids : []).map(String))
  const taken = new Set(chatRuns.consume({ project, conversationId, ids: queue.filter((item) => wanted.has(item.id)).map((item) => item.id) }))
  if (!taken.size) return []
  const saved = await chatStore.setQueue(conversationId, queue.filter((item) => !taken.has(item.id)))
  announceChat(event, conversationId, 'queue', { queue: saved })
  return queue.filter((item) => taken.has(item.id))
})
ipcMain.handle('chat:delete', async (event, id) => { const result = await chatStore.remove(id); chatRuns.forget({ project: windowContext.project, conversationId: String(id || '') }); announceChat(event, id, 'deleted'); return result })
// Il lavoro dell'assistente su una conversazione: la finestra che lo guida lo annuncia, manda il testo che arriva e lo chiude; le altre lo seguono (chat-runs.cjs).
// Risponde se la conversazione è stata data a questa finestra: chi la prenota per primo la guida, l'altro riceve `false` e non deve avviare nulla.
ipcMain.handle('chat:run-start', (event, id) => chatRuns.start({ sender: event.sender, project: windowContext.project, conversationId: String(id || '') }))
ipcMain.on('chat:run-live', (event, id, live) => { chatRuns.live({ sender: event.sender, project: windowContext.project, conversationId: String(id || ''), live }) })
ipcMain.on('chat:run-end', (event, id) => { chatRuns.end({ sender: event.sender, project: windowContext.project, conversationId: String(id || '') }) })
ipcMain.handle('chat:runs', () => chatRuns.list(windowContext.project))
// Una riga di diagnostica dall'interfaccia (es. i passi di fine richiesta dell'assistente), nello stesso file del resto: i toast spariscono, il file resta.
ipcMain.on('diagnostic:log', (_event, line) => {
  try {
    const file = path.join(app.getPath('userData'), 'ai-diagnostics.log')
    require('node:fs').appendFileSync(file, `${new Date().toISOString()} [UI] ${String(line).slice(0, 500)}\n`)
  } catch { /* la diagnostica non deve mai bloccare */ }
})
ipcMain.handle('chat:cancel-run', (_event, id) => chatRuns.cancel({ project: windowContext.project, conversationId: String(id || '') }))
ipcMain.handle('chat:open-folder', () => shell.openPath(chatStore.ensureDirectory()))
ipcMain.handle('spellcheck:get', () => spellcheckState())
ipcMain.handle('spellcheck:set-global', (_event, languages) => {
  const cleaned = Array.isArray(languages) ? [...new Set(languages.filter((language) => typeof language === 'string'))] : []
  fsSync.mkdirSync(app.getPath('userData'), { recursive: true })
  fsSync.writeFileSync(spellcheckFilePath(), JSON.stringify({ languages: cleaned }, null, 2))
  applySpellcheck()
  return spellcheckState()
})
ipcMain.handle('history:list', (_event, filePath) => projectFile.listVersions(filePath))
ipcMain.handle('history:get', (_event, { filePath, id }) => projectFile.getVersion(filePath, id))
ipcMain.handle('history:add', (_event, { filePath, markdown, label }) => projectFile.addVersion(filePath, String(markdown ?? ''), { label: label || '' }))
ipcMain.handle('history:delete', (_event, { filePath, id }) => projectFile.deleteVersion(filePath, id))
ipcMain.handle('workspace:get-project', () => windowContext.project)
ipcMain.handle('workspace:get-main', () => mainDirectory())
ipcMain.handle('workspace:choose-project', async () => {
  const result = await openDialog({ defaultPath: windowContext.project || undefined, properties: ['openDirectory', 'createDirectory'] })
  return result.canceled ? windowContext.project : setProject(result.filePaths[0])
})
// L'elenco dei progetti dello spazio attivo; i membri temporanei (aperti da un agente) sono segnati.
const listedProjects = () => {
  const temporary = workspacesStore.temporary()
  return workspacesStore.visibleProjects(projectsStore.list(), { temporary: true }).map((item) => (temporary.some((known) => samePath(known, item.path)) ? { ...item, temporary: true } : item))
}
ipcMain.handle('workspace:list-projects', () => listedProjects())
// Tutti i progetti dell'elenco, senza filtro: per scegliere i membri di uno spazio di lavoro.
ipcMain.handle('workspaces:all-projects', () => projectsStore.list())
ipcMain.handle('workspace:open-project', async (_event, directory, options = {}) => {
  const target = path.resolve(String(directory || ''))
  if (!(await fs.stat(target).then((stat) => stat.isDirectory(), () => false))) throw new Error(t('The project folder no longer exists'))
  return setProject(target, { join: options?.join !== false })
})
// Crea una cartella di progetto con il nome dato: la posizione si sceglie con la finestra di sistema.
ipcMain.handle('workspace:create-project', async (_event, name) => {
  const folderName = String(name || '').trim()
  if (!folderName || /[\\/:*?"<>|]/.test(folderName) || folderName === '.' || folderName === '..') throw new Error(t('Invalid name'))
  const result = await dialog.showOpenDialog(currentWindow(), { title: t('Choose where to create the project'), defaultPath: path.dirname(windowContext.project || app.getPath('documents')), properties: ['openDirectory', 'createDirectory'] })
  if (result.canceled) return null
  const target = path.join(result.filePaths[0], folderName)
  if (fsSync.existsSync(target)) throw new Error(t('An item with this name already exists'))
  await fs.mkdir(target)
  return setProject(target)
})
// Per l'assistente: crea un progetto nuovo (con l'OK dell'utente e la scelta della cartella) e vi collega i documenti indicati, senza copiarli.
// Non cambia progetto: lo fa il renderer, che prima salva la sessione corrente.
ipcMain.handle('tools:create-project', async (_event, { name, documents } = {}) => {
  const folderName = String(name || '').trim()
  if (!folderName || /[\\/:*?"<>|]/.test(folderName) || folderName === '.' || folderName === '..') throw new Error(t('Invalid name'))
  const linked = checkedPaths(null, documents)
  const listed = linked.map((file) => `• ${file}`).join('\n')
  const confirmed = await confirmInApp({
    message: t('The assistant wants to create the project "{name}"', { name: folderName }),
    detail: [
      linked.length ? `${t('These documents will be linked to it, not copied: any change goes to the original files, where they are now.')}\n${listed}` : t('No documents will be linked.'),
      t('The app will open the new project and the conversation will continue there.'),
    ].join('\n\n'),
    confirmLabel: t('Choose the folder…'),
  })
  if (!confirmed) return null
  const picked = await dialog.showOpenDialog(currentWindow(), { title: t('Choose where to create the project'), defaultPath: app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] })
  if (picked.canceled || !picked.filePaths[0]) return null
  const target = path.join(picked.filePaths[0], folderName)
  if (fsSync.existsSync(target)) throw new Error(t('An item with this name already exists'))
  await fs.mkdir(target)
  return { path: target, links: writeLinksTo(target, linked) }
})
ipcMain.handle('references:list', () => (windowContext.project ? referencesStore.list() : []))
// Riferimenti web (la stellina del browser): pagine salvate con una copia in Markdown in `.ow/web` (vedi web-references.cjs). Salvare o togliere una pagina riallinea
// subito la ricerca: la cartella `.ow/web` è la cartella di riferimento automatica `@web`.
async function webReferencesChanged() {
  watchReferences()
  if (!windowContext.knowledgeOn || !windowContext.project) return
  const folder = webStore.folder()
  if (webFolderOf(windowContext.project)) knowledge.sync(folder).catch(() => {}); else knowledge.clear(folder).catch(() => {})
  configureSemantic()
}
ipcMain.handle('webrefs:list', () => (windowContext.project ? webStore.list() : []))
ipcMain.handle('webrefs:find', (_event, url) => (windowContext.project ? webStore.find(String(url || '')) : null))
ipcMain.handle('webrefs:save', async (_event, page = {}) => {
  const entry = webStore.save({ url: String(page.url || ''), title: String(page.title || ''), markdown: String(page.markdown || ''), siteName: String(page.siteName || ''), source: String(page.source || 'user'), checkOnly: page.checkOnly === true })
  await webReferencesChanged()
  return entry
})
ipcMain.handle('webrefs:remove', async (_event, id) => {
  const list = webStore.remove(String(id || ''))
  await webReferencesChanged()
  return list
})
// Aggiunge una cartella di riferimento: si sceglie col dialogo (o, per il trascinamento, si passa il percorso).
ipcMain.handle('references:add', async (_event, directory) => {
  if (!windowContext.project) throw new Error(t('No project open'))
  let chosen = directory
  if (!chosen) {
    const result = await openDialog({ title: t('Choose a reference folder'), properties: ['openDirectory'] })
    if (result.canceled || !result.filePaths[0]) return null
    chosen = result.filePaths[0]
  }
  const added = referencesStore.add(chosen)
  startKnowledge()
  return added
})
// Ricollega un riferimento (di solito perché la cartella è stata spostata o rinominata): si sceglie la nuova posizione, la sigla non cambia.
// Tiene un riferimento approvato in via provvisoria: non sparisce più alla chiusura del progetto.
ipcMain.handle('references:keep', (_event, name) => referencesStore.keep(String(name)))
ipcMain.handle('references:update', async (_event, name) => {
  const reference = referencesStore.get(String(name))
  if (!reference) throw new Error(t('Reference not found'))
  const result = await dialog.showOpenDialog(currentWindow(), {
    title: t('Choose the folder this reference should point to'),
    defaultPath: fsSync.existsSync(path.dirname(reference.path)) ? path.dirname(reference.path) : undefined,
    properties: ['openDirectory'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const updated = referencesStore.update(reference.name, result.filePaths[0])
  knowledge.clear(reference.path).catch(() => {})
  startKnowledge()
  return updated
})
ipcMain.handle('references:remove', (_event, name) => {
  const reference = referencesStore.get(String(name))
  const remaining = referencesStore.remove(String(name))
  // Le voci della cartella escono dall'indice (se un altro progetto la usa ancora, si rifanno alla sua prossima apertura).
  if (reference) knowledge.clear(reference.path).catch(() => {})
  watchReferences()
  return remaining
})
ipcMain.handle('references:reveal', async (_event, name) => {
  const reference = referencesStore.get(String(name))
  if (!reference || !fsSync.existsSync(reference.path)) throw new Error(t('Folder not found'))
  const failure = await shell.openPath(reference.path)
  if (failure) throw new Error(failure)
})
ipcMain.handle('links:list', () => (windowContext.project ? linksStore.list() : []))
ipcMain.handle('links:remove', (_event, target) => linksStore.remove(target))
// Aggiorna un collegamento: si sceglie il file a cui deve puntare (di solito lo stesso documento, spostato o rinominato).
ipcMain.handle('links:update', async (_event, target) => {
  if (!linksStore.has(String(target))) throw new Error(t('Link not found'))
  const result = await dialog.showOpenDialog(currentWindow(), {
    title: t('Choose the file this link should point to'),
    defaultPath: fsSync.existsSync(path.dirname(String(target))) ? path.dirname(String(target)) : undefined,
    properties: ['openFile'],
    filters: [markdownFilter],
  })
  if (result.canceled || !result.filePaths[0]) return null
  return linksStore.update(String(target), result.filePaths[0])
})
ipcMain.handle('links:reveal', (_event, target) => {
  if (!linksStore.has(String(target)) || !fsSync.existsSync(String(target))) throw new Error(t('File not found'))
  shell.showItemInFolder(path.resolve(String(target)))
})
ipcMain.handle('chat:copy-to-project', (_event, { id, target } = {}) => chatStore.copyTo(String(id || ''), String(target || '')))
ipcMain.handle('workspace:remove-project', (_event, directory) => {
  projectsStore.remove(String(directory || ''))
  projectCache.forget(String(directory || ''))
  // Tolto dall'elenco, esce da tutti gli spazi di lavoro.
  try { workspacesStore.removeEverywhere(String(directory || '')); notifyWorkspaces() } catch (error) { console.error('Spazi di lavoro non aggiornati:', error.message) }
  return listedProjects()
})
// Per l'assistente: sposta nel cestino (con la conferma dell'utente) o sposta/rinomina dentro il progetto.
ipcMain.handle('folders:set-mark', (_event, { folder, mark, on } = {}) => folderMarks.set(folder, mark, on === true))
ipcMain.handle('folders:mark', (_event, args) => markFolder(folderMarks, args))
ipcMain.handle('folders:root-marks', () => (windowContext.project ? folderMarks.list().find((item) => item.path === '')?.marks || [] : []))
ipcMain.handle('folders:describe', () => (windowContext.project ? describeMarks(folderMarks.list()) : ''))
// La memoria del progetto e quella globale, viste come una (global-memory.cjs).
const combinedMemory = createCombinedMemory({ project: memoryStore, dataDirectory: () => app.getPath('userData'), workspaces: workspacesStore })
ipcMain.handle('memory:list', () => combinedMemory.list())
ipcMain.handle('memory:add', (_event, entry) => combinedMemory.add(entry))
ipcMain.handle('memory:propose', (_event, proposal) => combinedMemory.propose(proposal))
ipcMain.handle('memory:update', (_event, { id, changes } = {}) => combinedMemory.update(id, changes))
ipcMain.handle('memory:delete', (_event, id) => combinedMemory.remove(id))
ipcMain.handle('tools:delete-path', async (_event, relativePath) => {
  const { target, relative } = projectTools.resolvePath(relativePath)
  if (!relative) throw new Error(t('The project folder cannot be deleted from here'))
  if (!fsSync.existsSync(target)) throw new Error(t('This path is not accessible'))
  // Un file marcato `temp~…` è un file di passaggio dell'assistente: lo toglie senza chiedere (nel cestino, quindi si recupera). Cartelle e tutto il resto: sempre la conferma.
  const temporary = isTempFile(target) && fsSync.statSync(target).isFile() && !originalsOf(target).length
  const deleted = await deletePath(target, { confirm: !temporary })
  return { deleted: Boolean(deleted), also: deleted ? deleted.slice(1) : [], absolute: target, path: relative, temporary }
})
// Copia dentro il progetto un file (o una cartella) che sta altrove: un riferimento (`@sigla/…`), un percorso assoluto approvato dall'utente (vedi approveOutsidePath)
// o un altro punto del progetto. L'originale non si tocca e la destinazione non si sovrascrive mai: è così che l'assistente porta nel progetto ciò che un servizio MCP
// ha esportato fuori (le cartelle di riferimento restano in sola lettura). Tetti: 500 file e 200 MB per chiamata, niente collegamenti simbolici, mai `.ow`.
const COPY_MAX_FILES = 500
const COPY_MAX_BYTES = 200 * 1024 * 1024
ipcMain.handle('tools:copy-path', async (_event, { from, to } = {}) => {
  const wanted = await approveOutsidePath(from)
  let sourcePath
  if (String(wanted).startsWith('@')) {
    const reference = await outsideRoot(wanted)
    sourcePath = path.resolve(reference.root, reference.relative || '.')
    if (!isSameOrInside(reference.root, sourcePath)) throw new Error(t('Path is outside the project'))
  } else {
    sourcePath = projectTools.resolvePath(wanted).target
  }
  const destination = projectTools.resolvePath(to)
  if (!destination.relative) throw new Error(t('Invalid name'))
  if (!fsSync.existsSync(sourcePath)) throw new Error(t('This path is not accessible'))
  if (fsSync.existsSync(destination.target)) throw new Error(t('An item with this name already exists'))
  if (isSameOrInside(sourcePath, destination.target)) throw new Error(t('Invalid name'))
  const files = []
  let bytes = 0
  const collect = async (item) => {
    const info = await fs.lstat(item)
    if (info.isSymbolicLink()) return
    if (info.isDirectory()) {
      for (const name of await fs.readdir(item)) { if (name !== '.ow') await collect(path.join(item, name)) }
      return
    }
    if (!info.isFile()) return
    files.push(item)
    bytes += info.size
    if (files.length > COPY_MAX_FILES || bytes > COPY_MAX_BYTES) throw new Error(t('Too much to copy at once: copy a smaller folder or fewer files'))
  }
  await collect(sourcePath)
  if (!files.length) throw new Error(t('There is nothing to copy'))
  const single = (await fs.lstat(sourcePath)).isFile()
  if (single) {
    await fs.mkdir(path.dirname(destination.target), { recursive: true })
    await fs.copyFile(sourcePath, destination.target, fsSync.constants.COPYFILE_EXCL)
  } else {
    for (const file of files) {
      const target = path.join(destination.target, path.relative(sourcePath, file))
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.copyFile(file, target, fsSync.constants.COPYFILE_EXCL)
    }
  }
  return { from: sourcePath, to: destination.target, path: destination.relative, files: files.length }
})
ipcMain.handle('tools:move-path', async (_event, { from, to } = {}) => {
  const source = projectTools.resolvePath(from)
  const destination = projectTools.resolvePath(to)
  if (!source.relative || !destination.relative) throw new Error(t('Invalid name'))
  if (!fsSync.existsSync(source.target)) throw new Error(t('This path is not accessible'))
  if (fsSync.existsSync(destination.target)) throw new Error(t('An item with this name already exists'))
  const imagePlan = planImageMove(source.target, destination.target, imageScanOptions())
  await fs.mkdir(path.dirname(destination.target), { recursive: true })
  await fs.rename(source.target, destination.target)
  moveArtifacts(source.target, destination.target)
  applyImageMove(imagePlan)
  return { from: source.target, to: destination.target, path: destination.relative }
})
// Più documenti Markdown del progetto in un solo PDF o DOCX (strumento dell'assistente): il file nuovo sta nel progetto e non ne sovrascrive uno esistente.
const documentExporter = createDocumentExporter({
  resolvePath: (relativePath) => projectTools.resolvePath(relativePath),
  renderPdf: (html, filePath) => exportPdf(html, filePath),
  renderDocx: (html, title) => toDocx(html, title),
})
ipcMain.handle('tools:export-documents', (_event, request = {}) => documentExporter.exportDocuments({ ...request, tocTitle: t('Contents') }))
// Dalla finestra «Esporta più documenti»: l'utente ha scelto i file e il loro ordine; il file nuovo lo sceglie con la finestra di salvataggio del sistema (che chiede conferma se esiste già).
ipcMain.handle('document:export-documents', async (_event, { files, format, title, toc, pageBreaks } = {}) => {
  const extension = format === 'docx' ? '.docx' : '.pdf'
  const targetPath = await chooseSavePath({
    defaultPath: startingPath(`${exportName(title || t('Documents'))}${extension}`, windowContext.project ? path.join(windowContext.project, 'x.md') : null),
    filters: [format === 'docx' ? { name: 'Word', extensions: ['docx'] } : { name: 'PDF', extensions: ['pdf'] }],
  })
  if (!targetPath) return null
  const output = new RegExp(`\\${extension}$`, 'i').test(targetPath) ? targetPath : `${targetPath}${extension}`
  const result = await documentExporter.exportDocuments({ files, absoluteOutput: output, title, toc: toc === true, pageBreaks: pageBreaks !== false, tocTitle: t('Contents') })
  return { path: result.absolute, files: result.files.length, missingImages: result.missingImages.length }
})
ipcMain.handle('tools:create-directory', (_event, relativePath) => projectTools.createDirectory(relativePath))
ipcMain.handle('tools:create-file', (_event, { path: relativePath, content } = {}) => projectTools.createFile(relativePath, content))
// Dal file manager: nuova cartella, nuovo documento Markdown vuoto (type 'file') o nuovo file di testo vuoto (type 'text': .txt se manca l'estensione, altrimenti
// quella scelta, se non è di un file binario o di un tipo trattato a parte) dentro `parent`; restituisce il percorso assoluto creato.
ipcMain.handle('workspace:create-entry', async (_event, { parent, name, type } = {}) => {
  const base = resolveInProject(parent)
  let clean = String(name || '').trim()
  if (!clean || clean === '.' || clean === '..' || /[\\/:*?"<>|]/.test(clean)) throw new Error(t('Invalid name'))
  const directory = type === 'directory'
  const text = type === 'text'
  if (text) {
    try { clean = textFiles.newTextFileName(clean, { reserved: ['.docx', '.pdf', ...IMAGE_EXTENSIONS] }) } catch (error) {
      throw new Error(error.code === 'BINARY_TYPE' ? t('This kind of file cannot be created as text') : t('Invalid name'))
    }
  }
  const relative = path.relative(windowContext.project, path.join(base, clean)).split(path.sep).join('/')
  const final = directory || path.extname(clean) ? relative : `${relative}.md`
  if (fsSync.existsSync(path.join(windowContext.project, final))) throw new Error(t('An item with this name already exists'))
  // Dall'albero il nome lo sceglie l'utente: lo stesso nome in un'altra cartella è lecito (README.md, index.md…); il controllo sui doppioni vale per l'assistente.
  return (directory ? await projectTools.createDirectory(final) : await projectTools.createFile(final, '', { anyText: text })).absolute
})
ipcMain.handle('app:open-link', (_event, url) => (/^https?:\/\//i.test(String(url)) ? shell.openExternal(String(url)) : false))
ipcMain.handle('images:pick', async () => {
  const result = await openDialog({ kind: 'image', defaultPath: windowContext.project || undefined, properties: ['openFile'], filters: [{ name: t('Image'), extensions: IMAGE_EXTENSIONS.map((extension) => extension.slice(1)) }] })
  return result.canceled ? null : result.filePaths[0]
})
// Porta un'immagine (file esistente o dati incollati) accanto al documento, nella sua sottocartella images/, e restituisce il percorso assoluto.
// Così l'immagine resta nel progetto (e si sposta con lui) invece di puntare a un file fuori.
ipcMain.handle('images:import', async (_event, { documentPath, sourcePath, data, mime, name } = {}) => {
  if (!documentPath || !path.isAbsolute(String(documentPath))) throw new Error(t('Save the document first to add images'))
  const fromMime = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/bmp': '.bmp' }[mime]
  const extension = (sourcePath ? path.extname(sourcePath) : fromMime || '').toLowerCase()
  if (!IMAGE_EXTENSIONS.includes(extension)) throw new Error(t('Unsupported format: png, jpg, gif, webp and bmp are allowed'))
  const directory = path.join(path.dirname(path.resolve(String(documentPath))), 'images')
  await fs.mkdir(directory, { recursive: true })
  const base = (sourcePath ? path.basename(sourcePath, extension) : String(name || '').replace(/\.[^.]*$/, '') || `image-${Date.now()}`).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'image'
  let target = path.join(directory, `${base}${extension}`)
  for (let counter = 2; fsSync.existsSync(target); counter += 1) target = path.join(directory, `${base}-${counter}${extension}`)
  if (sourcePath) await fs.copyFile(sourcePath, target)
  else await fs.writeFile(target, Buffer.from(String(data || ''), 'base64'))
  return target
})
ipcMain.handle('workspace:import-files', (_event, request) => importFiles(request || {}))
ipcMain.handle('workspace:import-file-data', (_event, request) => importFileData(request || {}))
ipcMain.handle('edit:action', (event, action) => {
  const contents = event.sender
  if (action === 'cut') contents.cut()
  else if (action === 'copy') contents.copy()
  else if (action === 'paste') contents.paste()
  else if (action === 'selectAll') contents.selectAll()
})
ipcMain.handle('edit:replace-misspelling', (event, text) => event.sender.replaceMisspelling(String(text)))
ipcMain.handle('edit:add-dictionary', (event, word) => event.sender.session.addWordToSpellCheckerDictionary(String(word)))
ipcMain.handle('workspace:rename-path', (_event, request) => renamePath(request || {}))
ipcMain.handle('workspace:delete-path', (_event, target) => deletePath(target))
ipcMain.handle('workspace:delete-paths', (_event, targets) => deletePaths(targets))
ipcMain.handle('workspace:open-project-folder', async () => { if (!windowContext.project) throw new Error(t('No project open')); const failure = await shell.openPath(windowContext.project); if (failure) throw new Error(failure) })
// Trasforma una cartella del progetto in sotto-progetto: crea la sua `.ow` (impostazioni e contesto vuoti). Solo su richiesta esplicita dell'utente.
ipcMain.handle('workspace:create-subproject', async (_event, directory) => {
  const target = resolveInProject(directory)
  if (target === windowContext.project) throw new Error(t('The project folder is already a project'))
  if (!(await fs.stat(target).then((stat) => stat.isDirectory(), () => false))) throw new Error(t('Not a folder'))
  if (fsSync.existsSync(owDir(target))) throw new Error(t('This folder is already a project'))
  // Nasce che eredita il contesto del progetto padre; si può togliere dalle impostazioni del sotto-progetto.
  createProjectFile({ getProjectPath: () => target }).initialize({ inherit: true })
  return target
})
// Sposta una cartella (rename; tra dischi diversi la copia e poi toglie l'originale).
async function moveDirectory(source, destination) {
  try {
    await fs.rename(source, destination)
  } catch (error) {
    if (error.code !== 'EXDEV') throw error
    await fs.cp(source, destination, { recursive: true, errorOnExist: true, force: false })
    await fs.rm(source, { recursive: true, force: true })
  }
  try { relocateOwData(source, destination) } catch (error) { console.error('Dati del progetto non spostati:', error) }
}

const isInsideOf = isSameOrInside

// Cambia solo l'eredità del contesto di un progetto (le altre impostazioni e il contesto restano come sono).
function setInheritance(directory, inherit) {
  const file = createProjectFile({ getProjectPath: () => directory })
  const current = file.getSettings()
  file.saveSettings({ name: current.name, ai: { context: current.ai.context, language: current.ai.language, documentLanguage: current.ai.documentLanguage }, options: current.options, spellcheck: current.spellcheck, inherit })
}

// Sotto-progetto → progetto autonomo: la cartella, con la sua `.ow` (cronologia, note, memoria dei suoi file), esce dal progetto aperto
// e va nella cartella scelta. Diventa un progetto a sé, che non eredita più il contesto di nessun altro.
ipcMain.handle('workspace:move-subproject-out', async (_event, subproject) => {
  const source = resolveInProject(subproject)
  if (source === windowContext.project) throw new Error(t('The project folder cannot be renamed from here'))
  if (!fsSync.existsSync(owDir(source))) throw new Error(t('This folder is not a sub-project'))
  const confirmed = await confirmInApp({
    message: t('Make the sub-project "{name}" a standalone project?', { name: path.basename(source) }),
    detail: t('The folder is moved out of this project to the place you choose, with its history, notes and memory. It will no longer inherit the instructions of this project.'),
    confirmLabel: t('Choose the destination…'),
  })
  if (!confirmed) return null
  const picked = await dialog.showOpenDialog(currentWindow(), { title: t('Choose where to move the project'), defaultPath: path.dirname(windowContext.project), properties: ['openDirectory', 'createDirectory'] })
  if (picked.canceled || !picked.filePaths[0]) return null
  const parent = path.resolve(picked.filePaths[0])
  if (isInsideOf(windowContext.project, parent)) throw new Error(t('Choose a folder outside this project'))
  const target = path.join(parent, path.basename(source))
  if (fsSync.existsSync(target)) throw new Error(t('An item with this name already exists'))
  await moveDirectory(source, target)
  try { setInheritance(target, false) } catch (error) { console.error('Eredità non aggiornata:', error) }
  projectsStore.touch(target)
  notifyWorkspaces()
  return target
})

// Progetto autonomo → sotto-progetto: la cartella di un altro progetto (scelta dall'utente) viene spostata dentro `directory`, una cartella
// del progetto aperto, portandosi dietro la sua `.ow`. Da lì in poi eredita il contesto di questo progetto (si toglie dalle sue impostazioni).
ipcMain.handle('workspace:move-project-in', async (_event, directory) => {
  const destination = resolveInProject(directory)
  if (!(await fs.stat(destination).then((stat) => stat.isDirectory(), () => false))) throw new Error(t('Not a folder'))
  const picked = await dialog.showOpenDialog(currentWindow(), { title: t('Choose the project to move here'), defaultPath: path.dirname(windowContext.project), properties: ['openDirectory'] })
  if (picked.canceled || !picked.filePaths[0]) return null
  const source = path.resolve(picked.filePaths[0])
  if (!fsSync.existsSync(owDir(source))) throw new Error(t('This folder is not a project: it has no .ow folder'))
  if (isInsideOf(source, windowContext.project)) throw new Error(t('The open project cannot be moved into itself'))
  if (isInsideOf(windowContext.project, source)) throw new Error(t('This folder is already inside the open project'))
  const target = path.join(destination, path.basename(source))
  if (fsSync.existsSync(target)) throw new Error(t('An item with this name already exists'))
  const confirmed = await confirmInApp({
    message: t('Move the project "{name}" into this project?', { name: path.basename(source) }),
    detail: t('The folder is moved (not copied) to {destination} and becomes a sub-project, with its history, notes and memory. It will inherit the instructions of this project, unless you change it in its settings.', { destination }),
    confirmLabel: t('Move'),
  })
  if (!confirmed) return null
  await moveDirectory(source, target)
  try { setInheritance(target, true) } catch (error) { console.error('Eredità non aggiornata:', error) }
  projectsStore.remove(source)
  projectCache.forget(source)
  try { workspacesStore.removeEverywhere(source); notifyWorkspaces() } catch (error) { console.error('Spazi di lavoro non aggiornati:', error.message) }
  return target
})
// Sposta un progetto (anche non aperto) in un'altra cartella: l'elenco dei progetti e le sessioni seguono la nuova posizione.
// Se è il progetto aperto, resta aperto nel nuovo posto (l'interfaccia ricarica la sessione, che ora ha i percorsi aggiornati).
ipcMain.handle('workspace:move-project', async (_event, directory) => {
  const source = path.resolve(String(directory || ''))
  if (!(await fs.stat(source).then((stat) => stat.isDirectory(), () => false))) throw new Error(t('The project folder no longer exists'))
  const confirmed = await confirmInApp({
    message: t('Move the project "{name}"?', { name: path.basename(source) }),
    detail: t('The whole folder is moved to the place you choose, with its history, notes and memory.'),
    confirmLabel: t('Choose the destination…'),
  })
  if (!confirmed) return null
  const picked = await dialog.showOpenDialog(currentWindow(), { title: t('Choose where to move the project'), defaultPath: path.dirname(source), properties: ['openDirectory', 'createDirectory'] })
  if (picked.canceled || !picked.filePaths[0]) return null
  const parent = path.resolve(picked.filePaths[0])
  if (isInsideOf(source, parent)) throw new Error(t('Choose a folder outside the project'))
  const target = path.join(parent, path.basename(source))
  if (samePath(target, source)) return null
  if (fsSync.existsSync(target)) throw new Error(t('An item with this name already exists'))
  const wasOpen = Boolean(windowContext.project) && path.resolve(windowContext.project).toLowerCase() === source.toLowerCase()
  await moveDirectory(source, target)
  projectsStore.replace(source, target)
  projectCache.forget(source)
  // Un progetto spostato conserva il suo posto negli spazi di lavoro.
  try { workspacesStore.replacePath(source, target); notifyWorkspaces() } catch (error) { console.error('Spazi di lavoro non aggiornati:', error.message) }
  try { moveSessions(source, target) } catch (error) { console.error('Sessioni non aggiornate:', error) }
  if (wasOpen) await setProject(target)
  return { path: target, wasOpen }
})
// Mostra nel file manager la cartella di un progetto dell'elenco.
ipcMain.handle('projects:reveal', (_event, directory) => {
  const target = path.resolve(String(directory || ''))
  if (!projectsStore.list().some((item) => path.resolve(item.path).toLowerCase() === target.toLowerCase()) || !fsSync.existsSync(target)) throw new Error(t('The project folder no longer exists'))
  shell.openPath(target)
})
// Trascinamento in uscita: l'elemento (file o cartella del progetto, o documento collegato) parte come trascinamento nativo del sistema,
// così si può rilasciare in un'altra applicazione o nel file manager. Solo percorsi del progetto o collegati.
ipcMain.on('workspace:start-drag', (event, targets) => {
  try {
    const chosen = (Array.isArray(targets) ? targets : [targets]).slice(0, 50).map((item) => (linksStore.has(String(item)) ? path.resolve(String(item)) : resolveInProject(String(item)))).filter((item) => fsSync.existsSync(item))
    // Un documento Markdown porta con sé il suo originale (DOCX/PDF).
    const files = [...new Set(chosen.flatMap((item) => [item, ...originalsOf(item)]))]
    if (!files.length) return
    const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png')).resize({ width: 32, height: 32 })
    event.sender.startDrag(files.length > 1 ? { files, icon } : { file: files[0], icon })
  } catch (error) {
    console.error('Trascinamento non avviato:', error.message)
  }
})
ipcMain.handle('workspace:move-path', (_event, request) => moveIntoDirectory(request || {}))
// Dimensione e data di un file del progetto (per la scheda di visualizzazione di un'immagine).
ipcMain.handle('workspace:file-info', async (_event, target) => {
  const stats = await fs.stat(resolveInProject(target))
  return { size: stats.size, modified: Math.round(stats.mtimeMs) }
})
ipcMain.handle('workspace:reveal-path', (_event, target) => { shell.showItemInFolder(resolveInProject(target)) })
ipcMain.handle('workspace:list-directory', (_event, directory) => listDirectory(directory))
// Tutti i documenti Markdown del progetto (percorsi assoluti), per proporli mentre si scrive un collegamento.
const MAX_LINKABLE_DOCUMENTS = 5000
const listProjectDocuments = async (extensions = ['.md', '.markdown', '.mdown']) => {
  if (!windowContext.project) return []
  const found = []
  const walk = async (directory) => {
    let entries
    try { entries = await fs.readdir(directory, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (found.length >= MAX_LINKABLE_DOCUMENTS) return
      if (entry.name.startsWith('.')) continue
      const full = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        if (!hiddenDirectories.has(entry.name)) await walk(full)
      } else if (extensions.includes(path.extname(entry.name).toLowerCase())) {
        found.push(full)
      }
    }
  }
  await walk(windowContext.project)
  return found
}
ipcMain.handle('workspace:list-documents', () => listProjectDocuments())
// I documenti che si possono unire in un'esportazione (percorsi relativi al progetto, ordinati), per la finestra «Esporta più documenti».
ipcMain.handle('document:export-candidates', async () => {
  const project = windowContext.project
  if (!project) return { project: null, files: [] }
  const files = (await listProjectDocuments(['.md', '.markdown', '.mdown', '.txt'])).map((file) => path.relative(project, file).split(path.sep).join('/'))
  return { project, files: files.sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' })) }
})
// Le immagini incorporate nel testo (data:, per esempio quelle di un PDF o di un DOCX aperto) diventano file nella cartella images/ accanto al documento:
// il Markdown resta leggibile e le immagini seguono il documento. Il nome deriva dal contenuto, quindi salvare più volte non crea doppioni.
const EMBEDDED_DESTINATION = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,([A-Za-z0-9+/=]+)$/

// Si guardano i token immagine del documento (non il testo grezzo): un esempio dentro un blocco di codice o tra apici inversi non si tocca.
async function externalizeImages(markdown, markdownPath) {
  const embedded = findImages(markdown).filter((image) => image.destination && EMBEDDED_DESTINATION.test(image.destination.value))
  if (!embedded.length) return markdown
  const directory = path.join(path.dirname(markdownPath), 'images')
  const stem = path.basename(markdownPath).replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'image'
  const names = new Map()
  for (const image of embedded) {
    const [, type, data] = EMBEDDED_DESTINATION.exec(image.destination.value)
    if (names.has(data)) continue
    const buffer = Buffer.from(data, 'base64')
    const extension = type === 'jpeg' ? 'jpg' : type
    const name = `${stem}-${require('node:crypto').createHash('sha1').update(buffer).digest('hex').slice(0, 8)}.${extension}`
    await fs.mkdir(directory, { recursive: true })
    const target = path.join(directory, name)
    if (!fsSync.existsSync(target)) await fs.writeFile(target, buffer)
    names.set(data, name)
  }
  return rewriteImageDestinations(markdown, (image) => {
    const match = image.destination && EMBEDDED_DESTINATION.exec(image.destination.value)
    return match ? `images/${names.get(match[2])}` : null
  })
}

// `returnContent`: risponde { path, content } (il testo com'è finito nel file, con le immagini già esterne) invece del solo percorso: serve a chi tiene la base per fondere le modifiche esterne.
// `expectedContent`: il contenuto che l'app crede sia sul disco (la base della fusione). Se il file è diverso (e diverso anche da ciò che si sta scrivendo) un altro programma
// lo ha cambiato dopo l'ultima lettura: non si scrive nulla e si risponde { conflict: true, content } con il testo che c'è sul disco, perché chi chiama lo fonda con l'editor.
ipcMain.handle('document:save-markdown', async (event, { filePath, markdown, saveAs, defaultName, returnContent, expectedContent }) => {
  const targetPath = await chooseSavePath({
    filePath,
    saveAs,
    // `defaultName` (es. il titolo di un articolo salvato dal browser): propone quel nome nella cartella del progetto.
    defaultPath: startingPath(`${defaultName ? path.basename(String(defaultName)) : t('New document')}.md`),
    filters: [markdownFilter],
  })
  if (!targetPath) return null
  const markdownPath = /\.(md|markdown|mdown)$/i.test(targetPath) ? targetPath : `${targetPath}.md`
  markdown = await externalizeImages(markdown, markdownPath)
  const result = saveMarkdown(projectFile, markdownPath, markdown, { saveAs, expectedContent, returnContent })
  if (!result.conflict && !result.backupFailed) events.toOthers(event.sender, 'document:saved', { path: markdownPath })
  return result
})
// Nome proposto per un'esportazione: il titolo del documento (senza estensione né caratteri non ammessi), o "Nuovo documento".
const exportName = (name) => String(name || '').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || t('New document')
ipcMain.handle('document:export-docx', async (_event, { html, documentPath, name }) => {
  const targetPath = await chooseSavePath({
    defaultPath: startingPath(`${exportName(name)}.docx`, documentPath),
    filters: [{ name: 'Word', extensions: ['docx'] }],
  })
  if (!targetPath) return null
  const docxPath = /\.docx$/i.test(targetPath) ? targetPath : `${targetPath}.docx`
  // Caricato solo all'esportazione: html-to-docx dipende da un modulo che emette l'avviso di deprecazione di punycode.
  const document = await toDocx(html, t('New document'))
  await fs.writeFile(docxPath, document)
  return docxPath
})
// Markdown con le immagini incorporate (data: URI): un solo file .md, senza la cartella images/ né uno zip. Il documento originale non cambia.
ipcMain.handle('document:export-markdown-embedded', async (_event, { markdown, documentPath, name } = {}) => {
  const base = String(name || '').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || t('New document')
  const targetPath = await chooseSavePath({
    defaultPath: startingPath(`${base} (embedded).md`, documentPath),
    filters: [markdownFilter],
  })
  if (!targetPath) return null
  const markdownPath = /\.(md|markdown|mdown)$/i.test(targetPath) ? targetPath : `${targetPath}.md`
  const result = embedImages(String(markdown || ''), documentPath ? String(documentPath) : null)
  await fs.writeFile(markdownPath, result.markdown, 'utf8')
  return { path: markdownPath, embedded: result.embedded, missing: result.missing.length, tooLarge: result.tooLarge.length, remote: result.remote }
})
// L'inverso: da un Markdown con le immagini incorporate si ricava un .md leggero e le immagini in images/ accanto. Si lavora sul file su disco (anche decine
// di MB), senza passare dall'editor; il file originale non cambia. `source`: il file da convertire (altrimenti si sceglie).
ipcMain.handle('document:extract-markdown-images', async (event, { source, directory } = {}) => {
  let file = source ? String(source) : null
  if (!file) {
    const picked = await openDialog({ title: t('Markdown file with embedded images'), defaultPath: directory || windowContext.project || undefined, properties: ['openFile'], filters: [markdownFilter] })
    if (picked.canceled || !picked.filePaths[0]) return null
    file = picked.filePaths[0]
  }
  const base = path.basename(file).replace(/\.[^.]*$/, '')
  const text = await fs.readFile(file, 'utf8')
  if (!/data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(text)) return { path: null, count: 0 }
  const targetPath = await chooseSavePath({ defaultPath: path.join(path.dirname(file), `${base} (linked images).md`), filters: [markdownFilter] })
  if (!targetPath) return null
  const markdownPath = /\.(md|markdown|mdown)$/i.test(targetPath) ? targetPath : `${targetPath}.md`
  if (path.resolve(markdownPath).toLowerCase() === path.resolve(file).toLowerCase()) throw new Error(t('Choose a different file: the original is not modified'))
  // Il lavoro blocca questo processo per un po': prima si avvisa la finestra (che ha un processo suo) perché mostri l'attesa.
  events.toContents(event.sender, 'document:extract-markdown-images-start', { name: path.basename(file), size: (text.length / 1048576).toFixed(1) })
  await new Promise((resolve) => setTimeout(resolve, 60))
  const result = extractImages(text, { directory: path.join(path.dirname(markdownPath), 'images'), stem: base })
  await fs.writeFile(markdownPath, result.markdown, 'utf8')
  return { path: markdownPath, count: result.count, bytes: result.bytes }
})
// Una formula selezionata come file SVG (tracciati, senza caratteri esterni). `source`: la formula com'è nel documento, con i `$`.
ipcMain.handle('document:export-formula-svg', async (_event, { source, display, documentPath } = {}) => {
  const tex = display ? blockBody(String(source || '')) : inlineBody(String(source || '').trim())
  // La formula si disegna prima di chiedere dove salvarla: se è sbagliata, l'errore arriva subito.
  const svg = require('./math-svg.cjs').formulaToSvg(tex, { display: Boolean(display) })
  const targetPath = await chooseSavePath({ defaultPath: startingPath(`${t('Formula')}.svg`, documentPath), filters: [{ name: 'SVG', extensions: ['svg'] }] })
  if (!targetPath) return null
  const svgPath = /\.svg$/i.test(targetPath) ? targetPath : `${targetPath}.svg`
  await fs.writeFile(svgPath, svg, 'utf8')
  return svgPath
})
ipcMain.handle('document:print', (_event, { html }) => printDocument(String(html || '')))
ipcMain.handle('document:export-pdf', async (_event, { html, documentPath, name }) => {
  const targetPath = await chooseSavePath({
    defaultPath: startingPath(`${exportName(name)}.pdf`, documentPath),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })
  if (!targetPath) return null
  const pdfPath = /\.pdf$/i.test(targetPath) ? targetPath : `${targetPath}.pdf`
  await exportPdf(html, pdfPath)
  return pdfPath
})
// --- Client MCP: servizi esterni (stdio o HTTP) i cui strumenti l'assistente può usare. Si costruisce al primo uso (la cartella dei dati è nota solo a app avviata).
let mcpParts = null
function mcp() {
  if (mcpParts) return mcpParts
  const secrets = {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
    decrypt: (value) => safeStorage.decryptString(Buffer.from(value, 'base64')),
  }
  // Per il progetto aperto vale la catena dei progetti che lo contengono (un sotto-progetto eredita); per un altro, solo la sua cartella.
  const getChain = (directory) => {
    if (!windowContext.project || !samePath(directory, windowContext.project)) return [directory]
    const chain = projectFile.getContextChain(null).filter((entry) => entry.path !== null).map((entry) => path.resolve(windowContext.project, entry.path))
    if (!chain.some((entry) => samePath(entry, windowContext.project))) chain.push(path.resolve(windowContext.project))
    return [...new Map(chain.map((entry) => [entry.toLowerCase(), entry])).values()]
  }
  const store = createMcpServersStore({ directory: app.getPath('userData'), secrets, getChain })
  const client = createMcpClient({ log: (message) => aiProviders.log?.(message) })
  // Il permesso di usare un servizio, con lo strumento e gli argomenti di questa chiamata (per i servizi «a passaggio», che eseguono qualunque funzione del sito,
  // sono gli argomenti a dire che cosa succede). «Annulla» è il tasto di Esc: chiudere la finestra non deve spegnere il servizio.
  const confirm = async ({ server, tool, args, everyTime }) => {
    let detail = ''
    try { detail = JSON.stringify(args ?? {}, null, 2) } catch { detail = String(args) }
    if (detail.length > 600) detail = `${detail.slice(0, 600)}\n…`
    const choices = [['once', t('Only this time')], ...(everyTime ? [] : [['session', t('This session')], ['always', t('Always')]]), ['never', t('Never')], [false, t('Cancel')]]
    const { response } = await dialog.showMessageBox(currentWindow(), {
      type: 'question',
      buttons: choices.map(([, label]) => label),
      defaultId: choices.length - 1,
      cancelId: choices.length - 1,
      title: t('Service call'),
      message: t('Allow the assistant to use “{server}”?', { server }),
      detail: `${tool}\n${detail}`,
      noLink: true,
    })
    return choices[response]?.[0] ?? false
  }
  mcpParts = { store, client, service: createMcpService({ store, client, confirm, oauth: mcpOauth, openExternal: (url) => (/^https:\/\//.test(url) ? shell.openExternal(url) : false), log: (message) => aiProviders.log?.(message) }) }
  return mcpParts
}
const mcpProject = (directory) => (directory ? path.resolve(String(directory)) : windowContext.project)
const mcpKeys = (id) => [`g:${id}`, `p:${id}`]
// Ogni server porta anche il prefisso con cui l'assistente ne vede gli strumenti («prefisso__strumento»).
ipcMain.handle('mcp:list', (_event, { directory } = {}) => {
  const data = mcp().store.list(mcpProject(directory))
  const withSlug = (server) => ({ ...server, slug: slugOf(server.name) })
  return { ...data, global: data.global.map(withSlug), project: data.project.map(withSlug) }
})
// Controlla se i server rispondono (e ne rilegge gli strumenti): la schermata si aggiorna a ogni esito.
ipcMain.handle('mcp:check-server', (_event, { directory = null, id } = {}) => mcp().service.check(directory ? mcpProject(directory) : windowContext.project, id))
ipcMain.handle('mcp:save-server', async (_event, { directory = null, server, credentials } = {}) => {
  const { store, service } = mcp()
  const saved = store.save({ project: directory ? mcpProject(directory) : null, server, credentials })
  // Un server modificato riparte con la nuova configurazione.
  await Promise.all(mcpKeys(saved.id).map((key) => service.forget(key)))
  return saved
})
ipcMain.handle('mcp:remove-server', async (_event, { directory = null, id } = {}) => {
  const { store, service } = mcp()
  const removed = store.remove({ project: directory ? mcpProject(directory) : null, id })
  await Promise.all(mcpKeys(id).map((key) => service.forget(key)))
  return removed
})
ipcMain.handle('mcp:set-project-tools', (_event, { directory, id, names } = {}) => mcp().store.setProjectTools(mcpProject(directory), id, names))
ipcMain.handle('mcp:set-use', (_event, { directory, ids } = {}) => mcp().store.setUse(mcpProject(directory), ids))
// La conferma arriva dall'utente che ha visto comando o indirizzo per intero (la schermata lo mostra), mai da un'azione dell'assistente.
ipcMain.handle('mcp:trust-server', (_event, { directory, id } = {}) => mcp().store.trust(mcpProject(directory), id))
ipcMain.handle('mcp:test-server', (_event, { directory = null, id } = {}) => mcp().service.test(directory ? mcpProject(directory) : windowContext.project, id))
// Gli strumenti dei servizi che il progetto aperto usa, per il modello; un servizio che non parte finisce tra i problemi senza bloccare gli altri.
// Accesso OAuth a un servizio: si apre il browser e la risposta torna su un indirizzo locale; dura finché l'utente non esce o l'accesso non è revocato.
ipcMain.handle('mcp:sign-in', (_event, { directory = null, id } = {}) => mcp().service.signIn(directory ? mcpProject(directory) : windowContext.project, id))
ipcMain.handle('mcp:sign-out', (_event, { directory = null, id } = {}) => mcp().service.signOut(directory ? mcpProject(directory) : windowContext.project, id))
ipcMain.handle('mcp:tools', async () => (windowContext.project ? mcp().service.tools(windowContext.project) : { tools: [], problems: [] }))
// Canali di notifica per il debug (impostazioni > Strumenti): di default nessun toast per le chiamate ai servizi.
const noticeChannelOn = (key) => { try { return aiProviders.getSettings().noticeChannels?.[key] === true } catch { return false } }
const brief = (value, size) => { try { return JSON.stringify(value ?? {}).slice(0, size) } catch { return '' } }
ipcMain.handle('mcp:call-tool', async (_event, { name, args, autoApprove, session } = {}) => {
  if (!windowContext.project) throw new Error('No project open')
  if (noticeChannelOn('mcpCalls')) events.broadcast('app:notice', { level: 'info', message: `MCP: ${String(name).slice(0, 120)}`, detail: brief(args, 600) })
  try {
    return await mcp().service.call(windowContext.project, String(name), args, { autoApprove: autoApprove === true, session: String(session || '') })
  } catch (error) {
    if (noticeChannelOn('mcpErrors')) events.broadcast('app:notice', { level: 'warning', message: `MCP ${String(name).slice(0, 80)}: ${String(error?.message || error).slice(0, 220)}`, detail: brief(args, 600) })
    throw error
  }
})
// Il permesso di un servizio in un progetto, dalle sue impostazioni: chiedi al primo uso, sempre, mai.
ipcMain.handle('mcp:set-permission', (_event, { directory = null, id, value } = {}) => mcp().service.setPermission(directory ? mcpProject(directory) : windowContext.project, id, String(value)))
app.on('before-quit', () => { if (mcpParts) mcpParts.service.closeAll().catch(() => {}) })
ipcMain.handle('ai:get-settings', () => aiProviders.getSettings())
// Le impostazioni in vigore nel progetto aperto: le generali con sopra il modello scelto dal progetto.
ipcMain.handle('ai:get-effective-settings', () => aiProviders.getEffectiveSettings())
ipcMain.handle('ai:save-settings', (event, settings) => { const saved = aiProviders.saveSettings(settings); events.toOthers(event.sender, 'app:settings-changed', { scope: 'ai' }); return saved })
ipcMain.handle('ai:status', (_event, provider) => aiProviders.getStatus(provider))
ipcMain.handle('ai:presets', () => aiProviders.presets())
ipcMain.handle('ai:login', (_event, provider) => aiProviders.login(provider, {
  openExternal: (url) => (/^https:\/\//.test(url) ? shell.openExternal(url) : false),
}))
ipcMain.handle('ai:login-code', (_event, code) => aiProviders.submitLoginCode(code))
ipcMain.handle('ai:models', (_event, request) => aiProviders.listModels(request || {}))
ipcMain.handle('ai:model-inputs', (_event, request) => aiProviders.listModelInputs(request || {}))
ipcMain.handle('ai:has-api-key', (_event, provider) => aiProviders.hasApiKey(provider))
ipcMain.handle('ai:save-api-key', (_event, value, provider) => aiProviders.saveApiKey(value, provider))
ipcMain.handle('ai:chat', (_event, messages) => aiProviders.chat(messages))

// --- Password dei siti del browser interno: si propone di salvarle all'invio di un modulo di accesso e si compilano su richiesta (vedi browser-passwords.cjs).
let passwordParts = null
function passwords() {
  if (passwordParts) return passwordParts
  const secrets = {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
    decrypt: (value) => safeStorage.decryptString(Buffer.from(value, 'base64')),
  }
  passwordParts = { store: createPasswordStore({ directory: app.getPath('userData'), secrets }), offers: new Map() }
  return passwordParts
}
const PASSWORD_WORLD = 997
// Una pagina con un modulo di accesso: lo script (in un mondo separato dagli script del sito) segnala l'invio; la proposta di salvataggio va all'interfaccia SENZA la password,
// che resta qui finché l'utente non risponde.
// Una scheda nella sessione isolata degli agenti: le password dell'utente non vi entrano mai (né proposte di salvataggio né compilazione).
const isIsolatedBrowser = (contents) => {
  try { return contents.session === session.fromPartition(AGENT_PARTITION) } catch { return false }
}
function watchPasswordForms(contents) {
  if (isIsolatedBrowser(contents)) return
  const inject = () => { try { contents.executeJavaScriptInIsolatedWorld(PASSWORD_WORLD, [{ code: CAPTURE_SCRIPT }]).catch(() => {}) } catch { /* pagina chiusa */ } }
  contents.on('dom-ready', inject)
  // Il nome utente scritto in un passo precedente (accessi a più passi), per sito: vale pochi minuti.
  let userHint = null
  contents.on('console-message', (...args) => {
    const details = args[0] && typeof args[0].message === 'string' ? args[0] : null
    const capture = parseCapture(details ? details.message : args[2])
    if (!capture) return
    // Il sito è quello della pagina che ha scritto la riga (non quello che il contenuto dichiara): se nel frattempo si è passati ad altro, la proposta si scarta.
    const origin = originOf((details && details.frame && details.frame.origin) || contents.getURL())
    if (!origin || capture.origin !== origin) return
    const { store, offers } = passwords()
    if (!store.available() || store.isNever(origin)) return
    if (capture.kind === 'user') { userHint = { origin, username: capture.username, at: Date.now() }; return }
    const username = capture.username || (userHint && userHint.origin === origin && Date.now() - userHint.at < 10 * 60 * 1000 ? userHint.username : '')
    if (capture.username) userHint = { origin, username: capture.username, at: Date.now() }
    const known = store.find(origin, username)
    if (known && known.password === capture.password) return
    const id = require('node:crypto').randomUUID()
    offers.set(id, { origin, username, password: capture.password })
    while (offers.size > 20) offers.delete(offers.keys().next().value)
    events.toHostOf(contents, 'browser:password-offer', { contentsId: contents.id, offerId: id, origin, username, update: Boolean(known) })
  })
}
// Le richieste dell'interfaccia sulle pagine devono riguardare un browser di QUESTA finestra.
const ownGuest = (event, contentsId) => {
  const contents = webContents.fromId(Number(contentsId))
  if (!contents || contents.getType() !== 'webview' || contents.hostWebContents !== event.sender) throw new Error('Invalid page')
  return contents
}
ipcMain.handle('browser-passwords:status', () => ({ available: passwords().store.available() }))
ipcMain.handle('browser-passwords:list', () => ({ entries: passwords().store.list(), never: passwords().store.neverList() }))
ipcMain.handle('browser-passwords:remove', (_event, id) => { passwords().store.remove(String(id)) })
ipcMain.handle('browser-passwords:clear', () => { passwords().store.clear() })
ipcMain.handle('browser-passwords:remove-never', (_event, origin) => { passwords().store.removeNever(String(origin)) })
ipcMain.handle('browser-passwords:for-page', (event, contentsId) => {
  const contents = ownGuest(event, contentsId)
  const origin = originOf(contents.getURL())
  const { store } = passwords()
  if (isIsolatedBrowser(contents)) return { origin, available: false, isolated: true, entries: [] }
  return { origin, available: store.available(), entries: origin ? store.listFor(origin) : [] }
})
ipcMain.handle('browser-passwords:fill', async (event, { contentsId, id }) => {
  const contents = ownGuest(event, contentsId)
  if (isIsolatedBrowser(contents)) throw new Error(t('Saved passwords are not used in an isolated agent tab'))
  const credential = passwords().store.get(String(id))
  // Solo nel sito a cui la password appartiene.
  if (!credential || originOf(contents.getURL()) !== credential.origin) throw new Error(t('This password belongs to another site'))
  const result = await contents.executeJavaScriptInIsolatedWorld(PASSWORD_WORLD, [{ code: fillScript(credential) }])
  return { filled: result === 'ok' || result === 'user', userOnly: result === 'user' }
})
ipcMain.handle('browser-passwords:respond', (_event, { offerId, action }) => {
  const { store, offers } = passwords()
  const offer = offers.get(String(offerId))
  offers.delete(String(offerId))
  if (!offer) return { saved: false }
  if (action === 'save') { store.save(offer); return { saved: true } }
  if (action === 'never') store.addNever(offer.origin)
  return { saved: false }
})

// --- Accesso HTTP (Basic e Digest) delle pagine del browser interno: vedi browser-auth.cjs.
let authParts = null
function browserAuth() {
  authParts ||= createBrowserAuth({
    store: passwords().store,
    ask: (contents, request) => events.toHostOf(contents, 'browser:auth-request', request) > 0,
    dismiss: (contents, requestId) => events.toHostOf(contents, 'browser:auth-dismiss', requestId),
  })
  return authParts
}
ipcMain.handle('browser-auth:respond', (event, { requestId, answer } = {}) => {
  browserAuth().respond(String(requestId), answer || null, (contents) => contents.hostWebContents === event.sender)
})
function watchHttpAuth(contents) {
  contents.on('login', (event, details, authInfo, callback) => {
    if (!browserAuth().handles(authInfo)) return
    event.preventDefault()
    browserAuth().challenge(contents, details.url, authInfo, callback, { isolated: isIsolatedBrowser(contents) })
  })
  contents.on('did-stop-loading', () => authParts?.settled(contents))
  contents.on('destroyed', () => authParts?.closed(contents))
}

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() !== 'webview') return
  // Come in un browser: il clic centrale (o Ctrl+clic) su un link lo apre in una scheda nuova in secondo piano, un link con target="_blank" in una scheda nuova davanti.
  // La finestra vera non si apre mai; la scheda la crea l'interfaccia (BrowserPane → App), accanto a quella di partenza.
  contents.setWindowOpenHandler(({ url, disposition }) => {
    if (/^https?:/i.test(url)) events.toHostOf(contents, 'browser:open-tab', { contentsId: contents.id, url, background: disposition === 'background-tab' })
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => { if (!/^(https?:|about:blank)/i.test(url) && !PDF_FILE_URL.test(url)) event.preventDefault() })
  watchPasswordForms(contents)
  watchHttpAuth(contents)
  // Un clic (o la rotella) dentro la pagina non arriva alla finestra dell'app: la si avvisa, così i menu aperti si chiudono come con un clic altrove.
  contents.on('input-event', (_event, input) => {
    if (input.type === 'mouseDown' || input.type === 'mouseWheel') events.toHostOf(contents, 'browser:pointer-down', contents.id)
  })
  // Tasto destro nella pagina: il menu lo disegna l'interfaccia (stesso stile degli altri), qui si dice cosa c'è sotto il cursore.
  contents.on('context-menu', (_event, params) => {
    const host = events.windowFor(contents.hostWebContents)?.window
    if (!host) return
    // Dove aprire il menu: la posizione del cursore nella finestra (in pixel dell'interfaccia). Le coordinate di `params` sono quelle della pagina ospitata,
    // che non coincidono con quelle della finestra (barra, scala dello schermo, zoom): il cursore, invece, è il punto esatto del clic.
    let windowX = null
    let windowY = null
    try {
      const cursor = screen.getCursorScreenPoint()
      const bounds = host.getContentBounds()
      const zoom = host.webContents.getZoomFactor() || 1
      windowX = (cursor.x - bounds.x) / zoom
      windowY = (cursor.y - bounds.y) / zoom
    } catch { /* si ripiega sulle coordinate della pagina */ }
    events.toHostOf(contents, 'browser:context-menu', {
      contentsId: contents.id,
      x: params.x,
      y: params.y,
      windowX,
      windowY,
      linkURL: params.linkURL || '',
      srcURL: params.srcURL || '',
      mediaType: params.mediaType,
      hasImageContents: Boolean(params.hasImageContents),
      selectionText: String(params.selectionText || '').slice(0, 20000),
      isEditable: Boolean(params.isEditable),
      flags: params.editFlags,
      pageURL: params.pageURL || '',
    })
  })
})

// Lingua del processo principale: ricordata tra gli avvii, così il menu nasce già nella lingua giusta.
const languageFilePath = () => path.join(app.getPath('userData'), 'language.json')

function loadLanguage() {
  try { setLocale(JSON.parse(fsSync.readFileSync(languageFilePath(), 'utf8')).locale) } catch { /* prima esecuzione: inglese */ }
}

// Modalità di visualizzazione dei documenti (la sceglie l'interfaccia): serve al menu Visualizza per mostrare la voce attiva.
// La Home dei progetti è aperta: il menu disattiva le voci che agiscono sul documento (che non si vede).
ipcMain.on('home:changed', (_event, open) => {
  if (Boolean(open) === windowContext.homeOpen) return
  windowContext.homeOpen = Boolean(open)
  buildMenu()
})

// Apre un progetto in una nuova finestra, nello stesso processo (il nucleo è uno solo). `directory` assente = si sceglie la cartella. Lo stesso progetto può stare
// in più finestre: le schede e la sessione sono per finestra.
async function openProjectInNewWindow(directory) {
  let target = directory ? path.resolve(String(directory)) : ''
  if (!target) {
    const picked = await dialog.showOpenDialog(currentWindow(), { title: t('Open a project in a new window'), defaultPath: windowContext.project ? path.dirname(windowContext.project) : undefined, properties: ['openDirectory'] })
    if (picked.canceled || !picked.filePaths[0]) return false
    target = path.resolve(picked.filePaths[0])
  }
  if (!(await fs.stat(target).catch(() => null))?.isDirectory()) throw new Error(t('The folder does not exist'))
  await openWindow({ project: target })
  return true
}

// Disposizione delle bolle del grafo, condivisa da tutte le finestre: un file nei dati dell'app, con le sole chiavi della disposizione (chiamate sincrone, come il localStorage).
const layoutFile = () => path.join(app.getPath('userData'), 'graph-layout.json')
const LAYOUT_KEY_PATTERN = /^openwriter\.graphLayout\.v1(:[\w.-]+)?$/
const readLayoutStore = () => { try { const parsed = JSON.parse(fsSync.readFileSync(layoutFile(), 'utf8')); return parsed && typeof parsed === 'object' ? parsed : {} } catch { return {} } }
// Il nucleo è l'unico che scrive il file, e lo fa in un passo solo (le chiamate sono sincrone): leggere, cambiare e riscrivere non si intrecciano con un'altra finestra.
const changeLayoutStore = (change) => {
  try { const store = readLayoutStore(); change(store); writeFileAtomic(layoutFile(), JSON.stringify(store)) } catch (error) { console.error('Disposizione del grafo non salvata:', error.message) }
}
ipcMain.on('layout:get', (event, key) => { event.returnValue = LAYOUT_KEY_PATTERN.test(String(key)) ? (readLayoutStore()[String(key)] ?? null) : null })
ipcMain.on('layout:set', (event, key, value) => { if (LAYOUT_KEY_PATTERN.test(String(key))) changeLayoutStore((store) => { store[String(key)] = String(value).slice(0, 2_000_000) }); event.returnValue = true })
ipcMain.on('layout:remove', (event, key) => { if (LAYOUT_KEY_PATTERN.test(String(key))) changeLayoutStore((store) => { delete store[String(key)] }); event.returnValue = true })
ipcMain.on('layout:keys', (event) => { event.returnValue = Object.keys(readLayoutStore()) })
// Le posizioni delle bolle di uno spazio di lavoro: la fusione la fa il nucleo (layout-merge.cjs) e le altre finestre sono avvisate, così la rete si aggiorna anche sotto i loro occhi.
ipcMain.on('layout:merge', (event, key, nodes) => {
  if (LAYOUT_KEY_PATTERN.test(String(key))) {
    changeLayoutStore((store) => { store[String(key)] = mergeLayout(store[String(key)], nodes) })
    events.toOthers(event.sender, 'layout:changed')
  }
  event.returnValue = true
})
ipcMain.handle('project:open-new-window', (_event, directory) => openProjectInNewWindow(directory))

function buildMenu() {
  createApplicationMenu((command) => {
    if (command === 'open-project-new-window') { openProjectInNewWindow().catch((error) => console.error(error.message)); return }
    // «Seleziona tutto» vale solo per il riquadro in uso: con il focus dentro una pagina del browser, quella pagina; altrimenti decide l'interfaccia
    // (campo di testo, documento, scheda del browser, testo della chat). Il ruolo di sistema selezionava l'intera finestra: albero dei file, chat, editor.
    if (command === 'select-all') {
      const focused = webContents.getFocusedWebContents?.()
      if (focused && !focused.isDestroyed() && focused.getType() === 'webview' && focused.hostWebContents === currentWindow()?.webContents) focused.selectAll()
      else events.toFocused('document:command', 'select-all')
      return
    }
    if (['settings', 'open-project', 'about', 'check-updates', 'view-endless', 'view-pages'].includes(command) || command.startsWith('project-')) events.toFocused('app:command', command)
    else events.toFocused('document:command', command)
  }, { view: windowContext.viewMode, home: windowContext.homeOpen, project: Boolean(windowContext.project) })
}

ipcMain.on('view:changed', (_event, mode) => {
  if ((mode !== 'endless' && mode !== 'pages') || mode === windowContext.viewMode) return
  windowContext.viewMode = mode
  buildMenu()
})

// Caratteri scelti dal catalogo Google Fonts: scaricati una volta sola e salvati nei dati dell'app.
const fontsStore = createFontsStore({ directory: path.join(app.getPath('userData'), 'fonts') })
ipcMain.handle('fonts:catalog', () => fontsStore.catalog())
ipcMain.handle('fonts:list', () => fontsStore.list())
ipcMain.handle('fonts:install', (_event, family) => fontsStore.install(String(family)))
ipcMain.handle('fonts:remove', (_event, family) => fontsStore.remove(family))

// Preferenze dell'interfaccia (tema, lingua, layout…): un file nei dati dell'app, così non dipendono dall'indirizzo da cui si carica la pagina
// (il localStorage del browser cambia tra sviluppo e app installata). Il renderer le legge all'avvio in modo sincrono, per non far lampeggiare il tema.
const preferencesPath = () => path.join(app.getPath('userData'), 'preferences.json')
let preferences = null
let preferencesTimer = null

function loadPreferences() {
  if (preferences) return preferences
  const parsed = readJsonFile(preferencesPath(), {}, { label: 'interface preferences', isValid: (value) => value && typeof value === 'object' && !Array.isArray(value) })
  preferences = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  return preferences
}

function flushPreferences() {
  clearTimeout(preferencesTimer)
  preferencesTimer = null
  if (!preferences) return
  try {
    fsSync.mkdirSync(app.getPath('userData'), { recursive: true })
    writeFileAtomic(preferencesPath(), JSON.stringify(preferences, null, 2))
  } catch (error) {
    console.error('Preferenze non salvate:', error.message)
  }
}

ipcMain.on('preferences:load', (event) => { event.returnValue = loadPreferences() })
// `from`: la pagina che ha scelto il valore (le altre finestre lo ricevono, lei no); senza, a tutte.
function setPreferenceValue(key, value, from = null) {
  if (typeof key !== 'string' || !/^openwriter\.[A-Za-z0-9.]{1,60}$/.test(key) || typeof value !== 'string' || value.length > 20000) return
  loadPreferences()[key] = value
  clearTimeout(preferencesTimer)
  preferencesTimer = setTimeout(flushPreferences, 200)
  events.toOthers(from, 'preferences:changed', { key, value })
}
ipcMain.on('preferences:set', (event, key, value) => setPreferenceValue(key, value, event.sender))
app.on('before-quit', flushPreferences)

// Appunti di file con il sistema: copia/taglia dall'albero e incolla nel file manager o in altri programmi, e viceversa (vedi file-clipboard.cjs).
const CLIPBOARD_IGNORED = new Set(['.ow', '.git', 'node_modules'])
ipcMain.handle('clipboard:copy-files', async (_event, { paths, cut } = {}) => {
  const resolved = (Array.isArray(paths) ? paths : [paths]).map((item) => resolveInProject(String(item)))
  if (!resolved.length || resolved.includes(path.resolve(windowContext.project))) throw new Error(t('The project folder cannot be renamed from here'))
  // Un documento Markdown porta con sé il suo originale (DOCX/PDF): negli appunti vanno insieme.
  const withOriginals = [...new Set(resolved.flatMap((item) => [item, ...originalsOf(item)]))]
  await fileClipboard.write(withOriginals, cut ? 'cut' : 'copy')
  return resolved.length
})
// Incolla gli appunti di file nella cartella indicata. Quel che viene dal progetto e si è tagliato si sposta (cronologia, note e memoria lo seguono);
// il resto si copia: un "taglia" fatto in un altro programma lascia l'originale dov'è (non si cancella mai nulla fuori dal progetto).
ipcMain.handle('clipboard:paste-files', async (_event, { targetDirectory } = {}) => {
  const directory = resolveInProject(targetDirectory)
  if (!(await fs.stat(directory).then((stat) => stat.isDirectory(), () => false))) throw new Error(t('The destination is not a folder'))
  const clip = await fileClipboard.read()
  const result = { empty: !clip, copied: [], moved: [], skipped: 0, externalCut: false }
  if (!clip) return result
  const listed = clip.paths.map((item) => path.resolve(item))
  // Un originale (DOCX/PDF) elencato insieme al suo documento Markdown segue il documento: non si tratta a parte.
  const followsMarkdown = (item) => convertibleExtensions.includes(path.extname(item).toLowerCase()) && listed.some((other) => other !== item && path.extname(other).toLowerCase() === '.md' && originalsOf(other).includes(item))
  for (const given of clip.paths.slice(0, 200)) {
    try {
      const source = path.resolve(given)
      if (followsMarkdown(source)) continue
      const stats = await fs.stat(source)
      const inside = !path.relative(windowContext.project, source).startsWith('..') && !path.isAbsolute(path.relative(windowContext.project, source)) && source !== path.resolve(windowContext.project)
      if (inside && clip.cut) {
        const companions = originalsOf(source)
        const to = await moveIntoDirectory({ from: source, toDirectory: directory })
        if (to !== source) {
          result.moved.push({ from: source, to })
          for (const item of companions) result.moved.push({ from: item, to: path.join(directory, path.basename(item)) })
        }
        continue
      }
      if (clip.cut) result.externalCut = true
      if (stats.isDirectory()) {
        if (directory === source || directory.startsWith(source + path.sep) || CLIPBOARD_IGNORED.has(path.basename(source))) { result.skipped += 1; continue }
        const destination = await uniqueDestination(directory, path.basename(source))
        await fs.cp(source, destination, { recursive: true, errorOnExist: true, filter: (item) => !CLIPBOARD_IGNORED.has(path.basename(item)) })
        result.copied.push(destination)
      } else if (stats.isFile()) {
        const destination = await uniqueDestination(directory, path.basename(source))
        await fs.copyFile(source, destination, fsSync.constants.COPYFILE_EXCL)
        result.copied.push(destination)
        // Gli originali (DOCX/PDF) si copiano con il nuovo nome del documento.
        const newStem = path.basename(destination, path.extname(destination))
        for (const item of originalsOf(source)) {
          const target = path.join(directory, `${newStem}${path.extname(item)}`)
          if (!fsSync.existsSync(target)) await fs.copyFile(item, target, fsSync.constants.COPYFILE_EXCL)
        }
      } else {
        result.skipped += 1
      }
    } catch {
      result.skipped += 1
    }
  }
  return result
})

// Cambiamenti nella cartella del progetto fatti da fuori (file incollati, creati, spostati o eliminati con altri programmi): l'albero si aggiorna da solo.
function stopWorkspaceWatch() {
  windowContext.changedPaths = new Set()
  clearTimeout(windowContext.workspaceWatchTimer)
  clearTimeout(windowContext.annotationsWatchTimer)
  try { windowContext.workspaceWatcher?.close() } catch { /* già chiuso */ }
  windowContext.workspaceWatcher = null
  try { windowContext.dataWatcher?.close() } catch { /* già chiuso */ }
  windowContext.dataWatcher = null
  stopReferenceWatch()
}
function watchWorkspace() {
  stopWorkspaceWatch()
  const watched = windowContext.project
  if (!watched) return false
  // Il contesto della finestra in mano: la sorveglianza è sua, anche quando l'evento arriva fuori da qualunque richiesta.
  const context = currentEntry().context
  try {
    context.workspaceWatcher = fsSync.watch(watched, { recursive: true }, (_event, name) => {
      const parts = name ? String(name).split(/[\\/]/) : []
      onWorkspaceChange(parts, name)
    })
    context.workspaceWatcher.on('error', () => ambient.run(currentEntry(), stopWorkspaceWatch))
    // Dati fuori dal progetto: si sorvegliano a parte, con gli stessi percorsi di quando stanno in `.ow`.
    if (isExternal(watched)) {
      context.dataWatcher = fsSync.watch(owDir(watched), { recursive: true }, (_event, name) => {
        if (name) onWorkspaceChange(['.ow', ...String(name).split(/[\\/]/)], name)
      })
      context.dataWatcher.on('error', () => {})
    }
    watchReferences()
    return true
  } catch {
    // La sorveglianza non è disponibile (es. cartella di rete): resta il pulsante "Aggiorna".
    return false
  }

  function onWorkspaceChange(parts, name) {
      // Note e segnalibri scritti da altri programmi (per esempio l'agente tramite il server MCP): l'interfaccia li rilegge.
      const owner = parts.indexOf('.ow')
      if (owner !== -1 && (parts[owner + 1] === 'notes' || parts[owner + 1] === 'bookmarks' || parts[owner + 1] === 'memory.json')) {
        clearTimeout(context.annotationsWatchTimer)
        context.annotationsWatchTimer = setTimeout(() => events.toProject(watched, 'workspace:annotations-changed'), 300)
        return
      }
      // I segni delle cartelle scritti da un agente (server MCP): l'albero si rilegge; nessun documento è cambiato.
      if (owner !== -1 && parts[owner + 1] === 'folders.json') { events.toProject(watched, 'workspace:changed', []); return }
      if (parts.some((part) => CLIPBOARD_IGNORED.has(part))) return
      // Senza nome del file il sistema non dice cosa è cambiato: riscansione completa. Altrimenti si aggiorna solo quel percorso.
      if (context.knowledgeOn) knowledge.changed(watched, name ? [parts.join('/')] : null)
      // I percorsi cambiati (assoluti) viaggiano con la notifica, così l'interfaccia può rileggere i documenti aperti; `null` = non si sa quali.
      if (name && context.changedPaths) context.changedPaths.add(path.join(watched, String(name)))
      else context.changedPaths = null
      clearTimeout(context.workspaceWatchTimer)
      context.workspaceWatchTimer = setTimeout(() => {
        const paths = context.changedPaths ? [...context.changedPaths] : null
        context.changedPaths = new Set()
        events.toProject(watched, 'workspace:changed', paths)
      }, 400)
  }
}
ipcMain.handle('workspace:watch', watchWorkspace)
app.on('will-quit', () => { for (const entry of events.list()) ambient.run(entry, stopWorkspaceWatch) })
app.on('will-quit', () => { knowledge.close().catch(() => {}); gpuContext.close().catch(() => {}) })

// Ponte per il server MCP (vedi mcp-bridge.cjs): gli agenti esterni modificano i documenti aperti nell'editor, con le modifiche "da rivedere".
// L'utente lo spegne dalle impostazioni (Agenti (MCP)): preferenza openwriter.mcpEdit = "off".
const mcpBridge = createMcpBridge({
  directory: app.getPath('userData'),
  mode: app.isPackaged ? 'production' : 'development',
  // La finestra che mostra il progetto della richiesta (quella in primo piano, se lo mostra anche lei); se nessuna lo mostra (`open_project`), quella in primo piano.
  getWindow: (project) => {
    const front = events.focused()
    const shows = project && front?.context.project && samePath(front.context.project, project)
    return (shows ? front : events.forProject(project) || front)?.window || null
  },
  // Il progetto che un agente chiede è «aperto» se una finestra lo mostra; altrimenti vale quello della finestra in primo piano.
  getProjectPath: (wanted) => (wanted && events.forProject(wanted) ? wanted : events.focused()?.context.project || null),
  isEnabled: () => loadPreferences()['openwriter.mcpEdit'] !== 'off',
  // Con l'app aperta la ricerca per conoscenza di un agente esterno passa da qui: stessa ricerca dell'assistente, quindi anche per significato (se acceso).
  localTools: {
    search_knowledge: (args, context) => searchKnowledgeTool(args, 'read_document', { project: context?.project, granted: context?.granted || [] }),
    // Un agente cambia lo spazio di lavoro attivo (come l'utente dal selettore): l'interfaccia si aggiorna.
    open_workspace: (args) => {
      const wanted = String(args.name ?? '').trim()
      const found = /^all$/i.test(wanted) ? null : workspacesStore.find(wanted)
      if (!/^all$/i.test(wanted) && !found) throw new Error(`Workspace "${wanted}" not found. Available: ${['All', ...workspacesStore.list().map((item) => item.name)].join(', ')}`)
      workspacesStore.setActive(found ? found.id : 'all')
      notifyWorkspaces()
      return `The workspace "${found ? found.name : 'All'}" is now active in OpenWriter.`
    },
  },
})
ipcMain.on('mcp:response', (_event, id, payload) => mcpBridge.answer(id, payload))

// Trasporto HTTP del server MCP (vedi mcp-http.cjs): spento di default, lo attiva l'utente dalle impostazioni. Preferenze: openwriter.mcpHttp = "on",
// openwriter.mcpHttpReadOnly = "on" (senza strumenti di scrittura).
const mcpHttp = createMcpHttp({ directory: app.getPath('userData'), serverPath: path.join(__dirname, 'mcp-server.cjs'), packaged: app.isPackaged, execPath: process.execPath })
const startMcpHttp = (options = {}) => mcpHttp.start({ readOnly: loadPreferences()['openwriter.mcpHttpReadOnly'] === 'on', ...options })
ipcMain.handle('mcp:http-status', () => mcpHttp.status())
ipcMain.handle('mcp:http-set', async (_event, { enabled, renewToken, port } = {}) => {
  const preferencesNow = loadPreferences()
  // Porta scelta dall'utente: si salva (lancia se non è ammessa o è occupata); se il server era acceso, riparte sulla nuova.
  if (port !== undefined && port !== null) {
    const wasRunning = mcpHttp.status().running
    await mcpHttp.setPort(port)
    if (!wasRunning && enabled !== true) return mcpHttp.status()
    if (wasRunning && enabled === undefined) return startMcpHttp()
  }
  if (enabled === false) { mcpHttp.stop(); preferencesNow['openwriter.mcpHttp'] = 'off'; flushPreferences(); return mcpHttp.status() }
  preferencesNow['openwriter.mcpHttp'] = 'on'
  flushPreferences()
  return startMcpHttp({ renewToken: renewToken === true })
})
app.on('will-quit', () => { mcpHttp.stop() })
app.on('will-quit', () => mcpBridge.stop())

// Il browser integrato mantiene i login dopo un riavvio. I cookie con scadenza li tiene già la partizione persistente; quelli "di sessione"
// (senza scadenza: molti siti li usano per il login) Chromium li butta alla chiusura, quindi si rendono persistenti, con una scadenza di 30 giorni.
const SESSION_COOKIE_DAYS = 30
function keepBrowserLogins(browserSession) {
  const sameSite = { unspecified: 'unspecified', no_restriction: 'no_restriction', lax: 'lax', strict: 'strict' }
  browserSession.cookies.on('changed', (_event, cookie, _cause, removed) => {
    if (removed || !cookie.session) return
    const host = String(cookie.domain || '').replace(/^\./, '')
    if (!host) return
    browserSession.cookies.set({
      url: `http${cookie.secure ? 's' : ''}://${host}${cookie.path || '/'}`,
      name: cookie.name,
      value: cookie.value,
      ...(cookie.hostOnly ? {} : { domain: cookie.domain }),
      path: cookie.path || '/',
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
      sameSite: sameSite[cookie.sameSite] || 'unspecified',
      expirationDate: Math.floor(Date.now() / 1000) + SESSION_COOKIE_DAYS * 86400,
    }).catch(() => { /* cookie non valido (es. prefisso __Host-): resta di sessione */ })
  })
  // Prima di uscire si scrivono su disco, senza aspettare il salvataggio periodico di Chromium.
  let flushed = false
  app.on('before-quit', (event) => {
    if (flushed) return
    event.preventDefault()
    flushed = true
    Promise.race([browserSession.cookies.flushStore(), new Promise((resolve) => { setTimeout(resolve, 3000) })]).catch(() => {}).finally(() => app.quit())
  })
}

ipcMain.handle('app:get-version', () => app.getVersion())
// Il controllo automatico all'avvio è silenzioso (rete assente, limite di GitHub…); quello manuale segnala l'errore.
ipcMain.handle('app:latest-release', async (_event, silent) => fetchLatestRelease().catch((error) => { if (silent) return null; throw error }))
// Solo pagine di GitHub: il link arriva dal renderer.
ipcMain.handle('app:open-release', (_event, url) => (/^https:\/\/github\.com\//.test(String(url)) ? shell.openExternal(String(url)) : false))
ipcMain.handle('i18n:set-locale', (_event, code) => {
  const before = getLocale()
  const after = setLocale(code)
  if (after !== before) {
    try { fsSync.writeFileSync(languageFilePath(), JSON.stringify({ locale: after })) } catch (error) { console.error(error) }
    buildMenu()
  }
  return after
})

// Documenti Markdown aperti dal sistema (doppio clic, "Apri con", riga di comando): arrivano al renderer appena è pronto.
// L'app resta una sola: un secondo avvio passa i file a quella già aperta (solo nella versione installata, per non intralciare le prove in sviluppo).
const MARKDOWN_PATTERN = /\.(md|markdown|mdown)$/i
const pendingExternalDocuments = []
let externalDocumentsReady = false

// Cartelle passate all'app (la voce «Apri come progetto OpenWriter» del file manager, o la riga di comando): si aprono come progetto.
const folderArguments = (argv) => argv.slice(app.isPackaged ? 1 : 2).filter((argument) => {
  if (argument.startsWith('-') || MARKDOWN_PATTERN.test(argument)) return false
  try { return fsSync.statSync(argument).isDirectory() } catch { return false }
})
const pendingExternalProjects = []
function openExternalProject(directory) {
  const resolved = path.resolve(directory)
  if (!(externalDocumentsReady && events.toFocused('project:external', resolved))) pendingExternalProjects.push(resolved)
}
ipcMain.handle('project:take-external', () => pendingExternalProjects.splice(0))

const markdownArguments = (argv) => argv.slice(app.isPackaged ? 1 : 2).filter((argument) => !argument.startsWith('-') && MARKDOWN_PATTERN.test(argument) && fsSync.existsSync(argument))

async function openExternalDocument(filePath) {
  try {
    const document = await readDocument(path.resolve(filePath))
    if (!(externalDocumentsReady && events.toFocused('document:external', document))) pendingExternalDocuments.push(document)
  } catch (error) {
    console.error('Documento non aperto:', error.message)
  }
}

ipcMain.handle('document:take-external', () => {
  externalDocumentsReady = true
  return pendingExternalDocuments.splice(0)
})

// Integrazione con il sistema (Impostazioni → Associazioni): file Markdown associati all'app e voce «Apri come progetto OpenWriter» nel file manager, per piattaforma
// (vedi system-integration.cjs). Solo nella versione installata.
const systemIntegration = createSystemIntegration({
  platform: process.platform,
  exePath: process.execPath,
  packaged: app.isPackaged,
  label: () => t('Open as OpenWriter project'),
  run: (file, args) => new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 15000 }, (error, stdout) => resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: String(stdout || '') }))
  }),
})
ipcMain.handle('integration:status', () => systemIntegration.status())
ipcMain.handle('integration:set-markdown', (_event, on) => systemIntegration.setMarkdown(on === true))
ipcMain.handle('integration:set-folder-menu', (_event, on) => systemIntegration.setFolderMenu(on === true))
// Windows non permette di imporre l'app predefinita: si apre la pagina delle App predefinite, dove l'utente sceglie.
ipcMain.handle('integration:open-default-apps', () => (process.platform === 'win32' ? shell.openExternal('ms-settings:defaultapps').then(() => true, () => false) : false))

if (app.isPackaged && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const window = events.focused()?.window
    if (window) {
      if (window.isMinimized()) window.restore()
      window.focus()
    }
    for (const filePath of markdownArguments(argv)) openExternalDocument(filePath)
    for (const directory of folderArguments(argv)) openExternalProject(directory)
  })
}

// macOS consegna i file con questo evento (anche prima che l'app sia pronta).
app.on('open-file', (event, filePath) => {
  event.preventDefault()
  if (MARKDOWN_PATTERN.test(filePath)) openExternalDocument(filePath)
  else { try { if (fsSync.statSync(filePath).isDirectory()) openExternalProject(filePath) } catch { /* non esiste */ } }
})

app.whenReady().then(async () => {
  // La memoria globale scritta da un agente (server MCP) compare subito in tutte le finestre.
  try {
    const directory = path.join(globalMemoryDirectory(app.getPath('userData')), '.ow')
    fsSync.mkdirSync(directory, { recursive: true })
    let timer = null
    fsSync.watch(directory, () => { clearTimeout(timer); timer = setTimeout(() => events.broadcast('workspace:annotations-changed'), 300) }).on('error', () => {})
  } catch { /* senza sorveglianza il pannello si aggiorna riaprendolo */ }
  protocol.handle('ow-file', (request) => {
    const file = path.normalize(decodeURIComponent(new URL(request.url).pathname.slice(1)))
    if (!IMAGE_EXTENSIONS.includes(path.extname(file).toLowerCase())) return new Response('Forbidden', { status: 403 })
    return net.fetch(pathToFileURL(file).toString())
  })
  const browserSession = session.fromPartition(BROWSER_PARTITION)
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  browserSession.on('will-download', (event) => event.preventDefault())
  keepBrowserLogins(browserSession)
  // La sessione isolata degli agenti: stesse chiusure di quella del browser, ma gli accessi non si conservano (resta in memoria).
  const agentSession = session.fromPartition(AGENT_PARTITION)
  agentSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  agentSession.on('will-download', (event) => event.preventDefault())
  loadLanguage()
  const first = await openWindow()
  ambient.run({ window: first, context: lastEntry.context }, buildMenu)
  // A save during shutdown may have detected damage before the warning could be displayed.
  sessionsWarning.warnPendingCopy().catch((error) => console.error(error.message))
  // Il ponte e il server HTTP degli agenti li serve questo processo, sempre.
  mcpBridge.start()
  if (loadPreferences()['openwriter.mcpHttp'] === 'on') startMcpHttp().catch((error) => console.error('Server MCP HTTP non avviato:', error.message))
  for (const filePath of markdownArguments(process.argv)) openExternalDocument(filePath)
  for (const directory of folderArguments(process.argv)) openExternalProject(directory)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow().catch((error) => console.error(error.message))
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
