const { contextBridge, ipcRenderer, webUtils } = require('electron')

// Preferenze dell'interfaccia lette all'avvio, in modo sincrono: la pagina sa subito tema e lingua (vedi src/lib/preferences.js).
const preferenceValues = ipcRenderer.sendSync('preferences:load') || {}
const preferenceListeners = new Set()
ipcRenderer.on('preferences:changed', (_event, { key, value }) => {
  preferenceValues[key] = value
  for (const callback of preferenceListeners) { try { callback(key, value) } catch { /* chi ascolta non deve fermare gli altri */ } }
})

contextBridge.exposeInMainWorld('electronAPI', {
  preferences: {
    values: preferenceValues,
    set: (key, value) => ipcRenderer.send('preferences:set', key, value),
    // Un'altra finestra ha cambiato una preferenza: `values` si aggiorna (chi la legge dopo la trova) e chi ascolta è avvisato.
    onChange: (callback) => { preferenceListeners.add(callback); return () => preferenceListeners.delete(callback) },
  },
  // Le impostazioni generali (assistente, correttore…) le ha cambiate un'altra finestra: `{ scope }`.
  onSettingsChanged: (callback) => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('app:settings-changed', listener)
    return () => ipcRenderer.removeListener('app:settings-changed', listener)
  },
  copyFilesToClipboard: (request) => ipcRenderer.invoke('clipboard:copy-files', request),
  pasteFilesFromClipboard: (request) => ipcRenderer.invoke('clipboard:paste-files', request),
  watchWorkspace: () => ipcRenderer.invoke('workspace:watch'),
  onAnnotationsChanged: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('workspace:annotations-changed', listener)
    return () => ipcRenderer.removeListener('workspace:annotations-changed', listener)
  },
  onPathMoved: (callback) => {
    const listener = (_event, move) => callback(move)
    ipcRenderer.on('workspace:path-moved', listener)
    return () => ipcRenderer.removeListener('workspace:path-moved', listener)
  },
  onWorkspaceChanged: (callback) => {
    const listener = (_event, paths) => callback(paths)
    ipcRenderer.on('workspace:changed', listener)
    return () => ipcRenderer.removeListener('workspace:changed', listener)
  },
  setViewMode: (mode) => ipcRenderer.send('view:changed', mode),
  // La Home dei progetti è aperta (il documento non si vede): il menu disattiva ciò che lo modifica o lo cerca.
  setHomeOpen: (open) => ipcRenderer.send('home:changed', Boolean(open)),
  fonts: {
    catalog: () => ipcRenderer.invoke('fonts:catalog'),
    list: () => ipcRenderer.invoke('fonts:list'),
    install: (family) => ipcRenderer.invoke('fonts:install', family),
    remove: (family) => ipcRenderer.invoke('fonts:remove', family),
  },
  listAllProjects: () => ipcRenderer.invoke('workspaces:all-projects'),
  listWorkspaces: () => ipcRenderer.invoke('workspaces:list'),
  createWorkspace: (input) => ipcRenderer.invoke('workspaces:create', input),
  renameWorkspace: (id, name) => ipcRenderer.invoke('workspaces:rename', id, name),
  setWorkspaceMembers: (id, projects) => ipcRenderer.invoke('workspaces:set-members', id, projects),
  addProjectToWorkspace: (id, project) => ipcRenderer.invoke('workspaces:add-project', id, project),
  removeProjectFromWorkspace: (id, project) => ipcRenderer.invoke('workspaces:remove-project', id, project),
  removeWorkspace: (id) => ipcRenderer.invoke('workspaces:remove', id),
  setActiveWorkspace: (id) => ipcRenderer.invoke('workspaces:set-active', id),
  addTemporaryProject: (project) => ipcRenderer.invoke('workspaces:add-temporary', project),
  dismissTemporaryProject: (project) => ipcRenderer.invoke('workspaces:dismiss-temporary', project),
  adoptTemporaryProject: (project) => ipcRenderer.invoke('workspaces:adopt-temporary', project),
  onWorkspacesChanged: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('workspaces:changed', listener)
    return () => ipcRenderer.removeListener('workspaces:changed', listener)
  },
  openTextFile: (filePath) => ipcRenderer.invoke('text:open', filePath),
  saveTextFile: (payload) => ipcRenderer.invoke('text:save', payload),
  // Testo con caratteri Unicode che imitano grassetto, corsivo…: stili, applicazione, rimozione e conversione da e verso il Markdown (vedi unicode-text.cjs).
  textFormat: {
    styles: () => ipcRenderer.invoke('text-format:styles'),
    stylize: (request) => ipcRenderer.invoke('text-format:stylize', request),
    apply: (request) => ipcRenderer.invoke('text-format:apply', request),
    unstyle: (text) => ipcRenderer.invoke('text-format:unstyle', text),
    toText: (request) => ipcRenderer.invoke('text-format:to-text', request),
    toMarkdown: (request) => ipcRenderer.invoke('text-format:to-markdown', request),
  },
  openDocument: () => ipcRenderer.invoke('document:open'),
  openDocumentPath: (filePath, options) => ipcRenderer.invoke('document:open-path', filePath, options),
  reopenDocument: (filePath, options) => ipcRenderer.invoke('document:reopen', filePath, options),
  loadSession: () => ipcRenderer.invoke('session:load'),
  saveSession: (session) => ipcRenderer.invoke('session:save', session),
  saveSessionSync: (session) => ipcRenderer.sendSync('session:save-sync', session),
  startDrag: (paths) => ipcRenderer.send('workspace:start-drag', paths),
  // Percorsi dei file (e delle cartelle) rilasciati; un elemento senza percorso su disco è ignorato, uno ripetuto conta una volta.
  getDroppedPaths: (files) => [...new Set(files.map((file) => { try { return webUtils.getPathForFile(file) } catch { return '' } }).filter(Boolean))],
  importFiles: (request) => ipcRenderer.invoke('workspace:import-files', request),
  importFileData: (request) => ipcRenderer.invoke('workspace:import-file-data', request),
  getProjectSettings: () => ipcRenderer.invoke('project:get-settings'),
  getKnowledgeStatus: (directory) => ipcRenderer.invoke('project:knowledge-status', directory),
  rebuildKnowledge: (directory) => ipcRenderer.invoke('project:knowledge-rebuild', directory),
  getSemanticStatus: (directory) => ipcRenderer.invoke('semantic:status', directory),
  installSemanticPack: (directory, device) => ipcRenderer.invoke('semantic:install', directory, device),
  removeSemanticPack: (directory, device) => ipcRenderer.invoke('semantic:remove', directory, device),
  setSemanticDevice: (device) => ipcRenderer.invoke('semantic:set-device', device),
  setGpuPower: (power) => ipcRenderer.invoke('semantic:set-gpu-power', power),
  probeGpu: () => ipcRenderer.invoke('semantic:probe-gpu'),
  setSemanticEnabled: (enabled) => ipcRenderer.invoke('semantic:set-enabled', Boolean(enabled)),
  getIndexActivity: () => ipcRenderer.invoke('knowledge:activity'),
  setProjectQuickActions: (value) => ipcRenderer.invoke('project:set-quick-actions', value),
  // La disposizione delle bolle del grafo, in un file dei dati dell'app: la vedono tutte le finestre (vedi src/lib/graphLayoutStore.js).
  layoutStorage: {
    getItem: (key) => ipcRenderer.sendSync('layout:get', key),
    setItem: (key, value) => ipcRenderer.sendSync('layout:set', key, String(value)),
    removeItem: (key) => ipcRenderer.sendSync('layout:remove', key),
    keys: () => ipcRenderer.sendSync('layout:keys'),
    // Unisce le posizioni di alcune bolle a quelle ricordate: lo fa il nucleo, in un passo solo (layout-merge.cjs).
    merge: (key, nodes) => ipcRenderer.sendSync('layout:merge', key, nodes),
    onChanged: (callback) => { const listener = () => callback(); ipcRenderer.on('layout:changed', listener); return () => ipcRenderer.removeListener('layout:changed', listener) },
  },
  openProjectInNewWindow: (directory) => ipcRenderer.invoke('project:open-new-window', directory),
  setProjectQuickActionsFor: (directory, value) => ipcRenderer.invoke('projects:set-quick-actions', { directory, value }),
  setProjectAiOptions: (value) => ipcRenderer.invoke('project:set-ai-options', value),
  setProjectModelChoiceFor: (directory, choice) => ipcRenderer.invoke('projects:set-model-choice', { directory, choice }),
  getContextChain: (filePath) => ipcRenderer.invoke('project:context-chain', filePath),
  moveIntoDirectory: (request) => ipcRenderer.invoke('workspace:move-path', request),
  saveProjectSettings: (settings) => ipcRenderer.invoke('project:save-settings', settings),
  listVersions: (filePath) => ipcRenderer.invoke('history:list', filePath),
  getVersion: (filePath, id) => ipcRenderer.invoke('history:get', { filePath, id }),
  addVersion: (filePath, markdown, label) => ipcRenderer.invoke('history:add', { filePath, markdown, label }),
  deleteVersion: (filePath, id) => ipcRenderer.invoke('history:delete', { filePath, id }),
  editAction: (action) => ipcRenderer.invoke('edit:action', action),
  replaceMisspelling: (text) => ipcRenderer.invoke('edit:replace-misspelling', text),
  addToDictionary: (word) => ipcRenderer.invoke('edit:add-dictionary', word),
  onEditContextMenu: (callback) => {
    const listener = (_event, info) => callback(info)
    ipcRenderer.on('edit:context-menu', listener)
    return () => ipcRenderer.removeListener('edit:context-menu', listener)
  },
  // Conferme chieste dal processo principale: si mostrano nella finestra interna e si risponde con answerDialog.
  onDialogAsk: (callback) => {
    const listener = (_event, question) => callback(question)
    ipcRenderer.on('dialog:ask', listener)
    return () => ipcRenderer.removeListener('dialog:ask', listener)
  },
  answerDialog: (id, answer) => ipcRenderer.send('dialog:answer', id, answer),
  // Comando e argomenti per avviare il server MCP (sola lettura) da un client di agenti.
  getMcpConfig: () => ipcRenderer.invoke('mcp:get-config'),
  getMcpHttp: () => ipcRenderer.invoke('mcp:http-status'),
  setMcpHttp: (request) => ipcRenderer.invoke('mcp:http-set', request),
  // Richieste di modifica dal server MCP (un agente): l'interfaccia le esegue sull'editor e risponde con answerMcp.
  onMcpRequest: (callback) => {
    const listener = (_event, request) => callback(request)
    ipcRenderer.on('mcp:request', listener)
    return () => ipcRenderer.removeListener('mcp:request', listener)
  },
  answerMcp: (id, payload) => ipcRenderer.send('mcp:response', id, payload),
  renamePath: (request) => ipcRenderer.invoke('workspace:rename-path', request),
  deletePath: (target) => ipcRenderer.invoke('workspace:delete-path', target),
  deletePaths: (targets) => ipcRenderer.invoke('workspace:delete-paths', targets),
  openProjectFolder: () => ipcRenderer.invoke('workspace:open-project-folder'),
  createSubproject: (directory) => ipcRenderer.invoke('workspace:create-subproject', directory),
  revealPath: (target) => ipcRenderer.invoke('workspace:reveal-path', target),
  getFileInfo: (target) => ipcRenderer.invoke('workspace:file-info', target),
  getSpellcheck: () => ipcRenderer.invoke('spellcheck:get'),
  setSpellcheckLanguages: (languages) => ipcRenderer.invoke('spellcheck:set-global', languages),
  // Un documento si modifica in una finestra alla volta (document-owners.cjs). `setHeld(paths)` dichiara quelli che questa finestra vuole modificare e risponde con quelli
  // rifiutati (li sta già modificando un'altra); `onReleased` avvisa quando uno si libera; `focusOwner` porta avanti la finestra che lo modifica; `onReveal` (in quella finestra)
  // chiede di mostrare la scheda; `onSaved` avvisa che un'altra finestra ha salvato un documento.
  documents: {
    setHeld: (paths) => ipcRenderer.invoke('documents:set-held', paths),
    focusOwner: (filePath) => ipcRenderer.invoke('documents:focus-owner', filePath),
    onReleased: (callback) => { const listener = (_event, payload) => callback(payload); ipcRenderer.on('documents:released', listener); return () => ipcRenderer.removeListener('documents:released', listener) },
    onReveal: (callback) => { const listener = (_event, payload) => callback(payload); ipcRenderer.on('documents:reveal', listener); return () => ipcRenderer.removeListener('documents:reveal', listener) },
    onSaved: (callback) => { const listener = (_event, payload) => callback(payload); ipcRenderer.on('document:saved', listener); return () => ipcRenderer.removeListener('document:saved', listener) },
  },
  listConversations: () => ipcRenderer.invoke('chat:list'),
  getConversation: (id) => ipcRenderer.invoke('chat:get', id),
  getConversationState: (id) => ipcRenderer.invoke('chat:get-state', id),
  saveConversationState: (id, markdown) => ipcRenderer.invoke('chat:set-state', id, markdown),
  createConversation: (conversation) => ipcRenderer.invoke('chat:create', conversation),
  saveConversation: (conversation) => ipcRenderer.invoke('chat:save', conversation),
  setConversationQueue: (id, queue) => ipcRenderer.invoke('chat:set-queue', { id, queue }),
  // Consuma voci della coda (per inviarle): le ottiene una finestra sola. → le voci prese ({ id, text, now }).
  takeQueueItems: (id, ids) => ipcRenderer.invoke('chat:take-queue', { id, ids }),
  deleteConversation: (id) => ipcRenderer.invoke('chat:delete', id),
  // Una riga nel file di diagnostica (ai-diagnostics.log), per ciò che l'interfaccia non può mostrare in modo duraturo.
  logDiagnostic: (line) => ipcRenderer.send('diagnostic:log', line),
  // Il lavoro dell'assistente su una conversazione, condiviso tra le finestre dello stesso progetto (chat-runs.cjs). La finestra che lo guida usa start / live / end;
  // le altre ascoltano lo stato (`onState`), il testo che arriva (`onLive`) e le modifiche salvate (`onChanged`), e possono chiedere di fermarlo (`cancel`).
  chatRuns: {
    // → true se questa finestra guida la conversazione; false se un'altra la sta già guidando (allora non si avvia nulla).
    start: (id) => ipcRenderer.invoke('chat:run-start', id),
    live: (id, live) => ipcRenderer.send('chat:run-live', id, live),
    end: (id) => ipcRenderer.send('chat:run-end', id),
    list: () => ipcRenderer.invoke('chat:runs'),
    cancel: (id) => ipcRenderer.invoke('chat:cancel-run', id),
    onState: (callback) => { const listener = (_event, payload) => callback(payload); ipcRenderer.on('chat:run-state', listener); return () => ipcRenderer.removeListener('chat:run-state', listener) },
    onLive: (callback) => { const listener = (_event, payload) => callback(payload); ipcRenderer.on('chat:run-live', listener); return () => ipcRenderer.removeListener('chat:run-live', listener) },
    onChanged: (callback) => { const listener = (_event, payload) => callback(payload); ipcRenderer.on('chat:changed', listener); return () => ipcRenderer.removeListener('chat:changed', listener) },
    onCancel: (callback) => { const listener = (_event, payload) => callback(payload); ipcRenderer.on('chat:run-cancel', listener); return () => ipcRenderer.removeListener('chat:run-cancel', listener) },
  },
  openChatFolder: () => ipcRenderer.invoke('chat:open-folder'),
  listDirectoryForAi: (path, options) => ipcRenderer.invoke('tools:list-directory', path, options),
  readFileForAi: (request) => ipcRenderer.invoke('tools:read-file', request),
  listNotes: (filePath) => ipcRenderer.invoke('notes:list', filePath),
  listAllNotes: () => ipcRenderer.invoke('notes:list-all'),
  addNote: (request) => ipcRenderer.invoke('notes:add', request),
  updateNote: (request) => ipcRenderer.invoke('notes:update', request),
  deleteNote: (request) => ipcRenderer.invoke('notes:delete', request),
  listBookmarks: (filePath) => ipcRenderer.invoke('bookmarks:list', filePath),
  listAllBookmarks: () => ipcRenderer.invoke('bookmarks:list-all'),
  addBookmark: (request) => ipcRenderer.invoke('bookmarks:add', request),
  updateBookmark: (request) => ipcRenderer.invoke('bookmarks:update', request),
  deleteBookmark: (request) => ipcRenderer.invoke('bookmarks:delete', request),
  fetchImage: (url) => ipcRenderer.invoke('images:fetch', url),
  readImageFile: (path) => ipcRenderer.invoke('images:read-file', path),
  searchFilesForAi: (args) => ipcRenderer.invoke('tools:search-files', args),
  relatedForAi: (args) => ipcRenderer.invoke('tools:related', args),
  searchKnowledgeForAi: (args) => ipcRenderer.invoke('tools:search-knowledge', args),
  readImageDescription: (path) => ipcRenderer.invoke('images:read-description', path),
  writeImageDescription: (path, description) => ipcRenderer.invoke('images:write-description', path, description),
  captureRect: (rect) => ipcRenderer.invoke('images:capture-page', rect),
  onBrowserContextMenu: (callback) => {
    const listener = (_event, info) => callback(info)
    ipcRenderer.on('browser:context-menu', listener)
    return () => ipcRenderer.removeListener('browser:context-menu', listener)
  },
  // Password dei siti del browser: la password non esce mai dal processo principale (l'interfaccia vede solo sito e utente).
  browserPasswords: {
    status: () => ipcRenderer.invoke('browser-passwords:status'),
    list: () => ipcRenderer.invoke('browser-passwords:list'),
    remove: (id) => ipcRenderer.invoke('browser-passwords:remove', id),
    clear: () => ipcRenderer.invoke('browser-passwords:clear'),
    removeNever: (origin) => ipcRenderer.invoke('browser-passwords:remove-never', origin),
    forPage: (contentsId) => ipcRenderer.invoke('browser-passwords:for-page', contentsId),
    fill: (contentsId, id) => ipcRenderer.invoke('browser-passwords:fill', { contentsId, id }),
    respond: (offerId, action) => ipcRenderer.invoke('browser-passwords:respond', { offerId, action }),
    onOffer: (callback) => {
      const listener = (_event, offer) => callback(offer)
      ipcRenderer.on('browser:password-offer', listener)
      return () => ipcRenderer.removeListener('browser:password-offer', listener)
    },
  },
  // Accesso HTTP chiesto da un sito del browser: la password scritta va al processo principale, quella salvata non arriva mai qui.
  browserAuth: {
    respond: (requestId, answer) => ipcRenderer.invoke('browser-auth:respond', { requestId, answer }),
    onRequest: (callback) => {
      const listener = (_event, request) => callback(request)
      ipcRenderer.on('browser:auth-request', listener)
      return () => ipcRenderer.removeListener('browser:auth-request', listener)
    },
    onDismiss: (callback) => {
      const listener = (_event, requestId) => callback(requestId)
      ipcRenderer.on('browser:auth-dismiss', listener)
      return () => ipcRenderer.removeListener('browser:auth-dismiss', listener)
    },
  },
  onBrowserOpenTab: (callback) => {
    const listener = (_event, info) => callback(info)
    ipcRenderer.on('browser:open-tab', listener)
    return () => ipcRenderer.removeListener('browser:open-tab', listener)
  },
  onBrowserPointerDown: (callback) => {
    const listener = (_event, contentsId) => callback(contentsId)
    ipcRenderer.on('browser:pointer-down', listener)
    return () => ipcRenderer.removeListener('browser:pointer-down', listener)
  },
  browserContextAction: (request) => ipcRenderer.invoke('browser:context-action', request),
  saveBrowserImage: (request) => ipcRenderer.invoke('browser:save-image', request),
  fetchBrowserImage: (request) => ipcRenderer.invoke('browser:fetch-image', request),
  copyImage: (image) => ipcRenderer.invoke('images:copy', image),
  saveImage: (image) => ipcRenderer.invoke('images:save', image),
  captureWebview: (contentsId, region) => ipcRenderer.invoke('images:capture-webview', contentsId, region),
  // Un elemento della pagina per intero (selettore CSS; `body` = tutta la pagina): { images, tag, width, height, truncated }.
  captureElement: (contentsId, selector) => ipcRenderer.invoke('images:capture-element', contentsId, selector),
  // Un agente MCP chiede di guardare la scheda in primo piano dell'utente (con l'Isolamento web acceso): 'once', 'page' o 'no'.
  confirmAgentTabAccess: (request) => ipcRenderer.invoke('browser:confirm-agent-access', request),
  webRefs: {
    list: () => ipcRenderer.invoke('webrefs:list'),
    find: (url) => ipcRenderer.invoke('webrefs:find', url),
    save: (page) => ipcRenderer.invoke('webrefs:save', page),
    remove: (id) => ipcRenderer.invoke('webrefs:remove', id),
  },
  browserHistory: {
    // Con `{ agent: true }` si usa la cronologia dell'assistente invece di quella dell'utente.
    list: (options) => ipcRenderer.invoke('browser-history:list', options),
    add: (entry) => ipcRenderer.invoke('browser-history:add', entry),
    remove: (url, options) => ipcRenderer.invoke('browser-history:remove', url, options),
    clear: (options) => ipcRenderer.invoke('browser-history:clear', options),
  },
  setBrowserColorScheme: (request) => ipcRenderer.invoke('browser:set-color-scheme', request),
  guardAgentBrowser: (request) => ipcRenderer.invoke('browser:guard-agent', request),
  saveBrowserScreenshot: (request) => ipcRenderer.invoke('browser:save-screenshot', request),
  saveAttachment: (attachment) => ipcRenderer.invoke('chat:save-attachment', attachment),
  getAttachment: (id) => ipcRenderer.invoke('chat:get-attachment', id),
  setLocale: (code) => ipcRenderer.invoke('i18n:set-locale', code),
  getProject: () => ipcRenderer.invoke('workspace:get-project'),
  setFolderMark: (folder, mark, on) => ipcRenderer.invoke('folders:set-mark', { folder, mark, on }),
  markFolderForAi: (args) => ipcRenderer.invoke('folders:mark', args),
  rootFolderMarks: () => ipcRenderer.invoke('folders:root-marks'),
  describeFolderMarks: () => ipcRenderer.invoke('folders:describe'),
  listMemory: () => ipcRenderer.invoke('memory:list'),
  addMemory: (entry) => ipcRenderer.invoke('memory:add', entry),
  proposeMemory: (proposal) => ipcRenderer.invoke('memory:propose', proposal),
  updateMemory: (id, changes) => ipcRenderer.invoke('memory:update', { id, changes }),
  deleteMemory: (id) => ipcRenderer.invoke('memory:delete', id),
  deletePathForAi: (path) => ipcRenderer.invoke('tools:delete-path', path),
  copyPathForAi: (request) => ipcRenderer.invoke('tools:copy-path', request),
  movePathForAi: (request) => ipcRenderer.invoke('tools:move-path', request),
  createDirectoryForAi: (path) => ipcRenderer.invoke('tools:create-directory', path),
  createFileForAi: (request) => ipcRenderer.invoke('tools:create-file', request),
  exportDocumentsForAi: (request) => ipcRenderer.invoke('tools:export-documents', request),
  createProjectForAi: (request) => ipcRenderer.invoke('tools:create-project', request),
  moveSubprojectOut: (directory) => ipcRenderer.invoke('workspace:move-subproject-out', directory),
  moveProjectIn: (directory) => ipcRenderer.invoke('workspace:move-project-in', directory),
  getProjectIcon: (directory) => ipcRenderer.invoke('projects:get-icon', directory),
  pickProjectIcon: () => ipcRenderer.invoke('projects:pick-icon'),
  saveProjectIcon: (request) => ipcRenderer.invoke('projects:save-icon', request),
  removeProjectIcon: (directory) => ipcRenderer.invoke('projects:remove-icon', directory),
  moveProject: (directory) => ipcRenderer.invoke('workspace:move-project', directory),
  revealProject: (directory) => ipcRenderer.invoke('projects:reveal', directory),
  listReferences: () => ipcRenderer.invoke('references:list'),
  addReference: (directory) => ipcRenderer.invoke('references:add', directory),
  keepReference: (name) => ipcRenderer.invoke('references:keep', name),
  updateReference: (name) => ipcRenderer.invoke('references:update', name),
  removeReference: (name) => ipcRenderer.invoke('references:remove', name),
  revealReference: (name) => ipcRenderer.invoke('references:reveal', name),
  listLinks: () => ipcRenderer.invoke('links:list'),
  removeLink: (target) => ipcRenderer.invoke('links:remove', target),
  updateLink: (target) => ipcRenderer.invoke('links:update', target),
  revealLink: (target) => ipcRenderer.invoke('links:reveal', target),
  copyConversationToProject: (request) => ipcRenderer.invoke('chat:copy-to-project', request),
  createEntry: (request) => ipcRenderer.invoke('workspace:create-entry', request),
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  getLatestRelease: (silent = false) => ipcRenderer.invoke('app:latest-release', silent),
  openRelease: (url) => ipcRenderer.invoke('app:open-release', url),
  openLink: (url) => ipcRenderer.invoke('app:open-link', url),
  pickImage: () => ipcRenderer.invoke('images:pick'),
  importImage: (request) => ipcRenderer.invoke('images:import', request),
  getProjectSettingsFor: (directory) => ipcRenderer.invoke('projects:get-settings', directory),
  saveProjectSettingsFor: (directory, settings) => ipcRenderer.invoke('projects:save-settings', { directory, settings }),
  setProjectDataLocation: (directory, external) => ipcRenderer.invoke('projects:set-data-location', { directory, external }),
  exportProjectSetup: (directory) => ipcRenderer.invoke('projects:export-setup', { directory }),
  chooseProjectSetup: () => ipcRenderer.invoke('projects:import-setup-choose'),
  applyProjectSetup: (request) => ipcRenderer.invoke('projects:import-setup-apply', request),
  copyProjectContext: (request) => ipcRenderer.invoke('projects:copy-context', request),
  getMainProject: () => ipcRenderer.invoke('workspace:get-main'),
  listProjects: () => ipcRenderer.invoke('workspace:list-projects'),
  getProjectGraph: (options) => ipcRenderer.invoke('projects:graph', options),
  // La ricerca della Home. Con `onPartial(risposta)` (e un `args.stream`, un id scelto da chi chiede) i risultati arrivano a stadi mentre si trovano: prima le parole cercate, poi
  // un aggiornamento per ogni sinonimo; la risposta finale è la stessa di sempre. `cancelProjectSearch(id)` ferma il lavoro che resta.
  searchProjects: (args, onPartial) => {
    if (typeof onPartial !== 'function' || typeof args?.stream !== 'string') return ipcRenderer.invoke('projects:search', args)
    const listener = (_event, payload) => { if (payload.id === args.stream) onPartial(payload.partial) }
    ipcRenderer.on('projects:search-partial', listener)
    return ipcRenderer.invoke('projects:search', args).finally(() => ipcRenderer.removeListener('projects:search-partial', listener))
  },
  projectSearchLabels: (workspace) => ipcRenderer.invoke('projects:search-labels', { workspace }),
  cancelProjectSearch: (id) => ipcRenderer.send('projects:search-cancel', id),
  openProject: (directory, options) => ipcRenderer.invoke('workspace:open-project', directory, options),
  createProject: (name) => ipcRenderer.invoke('workspace:create-project', name),
  removeProject: (directory) => ipcRenderer.invoke('workspace:remove-project', directory),
  chooseProject: () => ipcRenderer.invoke('workspace:choose-project'),
  listDirectory: (directory) => ipcRenderer.invoke('workspace:list-directory', directory),
  listProjectDocuments: () => ipcRenderer.invoke('workspace:list-documents'),
  saveMarkdown: (payload) => ipcRenderer.invoke('document:save-markdown', payload),
  onExtractMarkdownImagesStart: (callback) => {
    const listener = (_event, info) => callback(info)
    ipcRenderer.on('document:extract-markdown-images-start', listener)
    return () => ipcRenderer.removeListener('document:extract-markdown-images-start', listener)
  },
  extractMarkdownImages: (request) => ipcRenderer.invoke('document:extract-markdown-images', request),
  exportMarkdownEmbedded: (request) => ipcRenderer.invoke('document:export-markdown-embedded', request),
  exportDocx: (html, options) => ipcRenderer.invoke('document:export-docx', { html, ...options }),
  exportFormulaSvg: (request) => ipcRenderer.invoke('document:export-formula-svg', request),
  printDocument: (html) => ipcRenderer.invoke('document:print', { html }),
  listExportCandidates: () => ipcRenderer.invoke('document:export-candidates'),
  exportDocuments: (request) => ipcRenderer.invoke('document:export-documents', request),
  exportPdf: (html, options) => ipcRenderer.invoke('document:export-pdf', { html, ...options }),
  skills: {
    list: (request) => ipcRenderer.invoke('skills:list', request),
    get: (request) => ipcRenderer.invoke('skills:get', request),
    save: (request) => ipcRenderer.invoke('skills:save', request),
    remove: (request) => ipcRenderer.invoke('skills:delete', request),
    parse: (markdown) => ipcRenderer.invoke('skills:parse', markdown),
    openFolder: (request) => ipcRenderer.invoke('skills:open-folder', request),
    setActive: (request) => ipcRenderer.invoke('skills:set-active', request),
    // Sceglie un file Markdown e ne restituisce i campi della skill (null se annullato), senza salvarla.
    importFile: () => ipcRenderer.invoke('skills:import-file'),
  },
  // Client MCP: servizi esterni che l'assistente può usare (vedi mcp-service.cjs). `directory` omesso = il progetto aperto; per i server globali `directory` è null.
  mcp: {
    list: (directory) => ipcRenderer.invoke('mcp:list', { directory }),
    saveServer: (request) => ipcRenderer.invoke('mcp:save-server', request),
    removeServer: (request) => ipcRenderer.invoke('mcp:remove-server', request),
    setProjectTools: (directory, id, names) => ipcRenderer.invoke('mcp:set-project-tools', { directory, id, names }),
    setUse: (directory, ids) => ipcRenderer.invoke('mcp:set-use', { directory, ids }),
    trustServer: (directory, id) => ipcRenderer.invoke('mcp:trust-server', { directory, id }),
    testServer: (directory, id) => ipcRenderer.invoke('mcp:test-server', { directory, id }),
    checkServer: (directory, id) => ipcRenderer.invoke('mcp:check-server', { directory, id }),
    signIn: (directory, id) => ipcRenderer.invoke('mcp:sign-in', { directory, id }),
    signOut: (directory, id) => ipcRenderer.invoke('mcp:sign-out', { directory, id }),
    tools: () => ipcRenderer.invoke('mcp:tools'),
    callTool: (name, args, options = {}) => ipcRenderer.invoke('mcp:call-tool', { name, args, autoApprove: options.autoApprove === true, session: options.session }),
    setPermission: (directory, id, value) => ipcRenderer.invoke('mcp:set-permission', { directory, id, value }),
  },
  ai: {
    getSettings: () => ipcRenderer.invoke('ai:get-settings'),
    getEffectiveSettings: () => ipcRenderer.invoke('ai:get-effective-settings'),
    saveSettings: (settings) => ipcRenderer.invoke('ai:save-settings', settings),
    getStatus: (provider) => ipcRenderer.invoke('ai:status', provider),
    getPresets: () => ipcRenderer.invoke('ai:presets'),
    login: (provider) => ipcRenderer.invoke('ai:login', provider),
    submitLoginCode: (code) => ipcRenderer.invoke('ai:login-code', code),
    listModels: (request) => ipcRenderer.invoke('ai:models', request),
    listModelInputs: (request) => ipcRenderer.invoke('ai:model-inputs', request),
    hasApiKey: (provider) => ipcRenderer.invoke('ai:has-api-key', provider),
    saveApiKey: (value, provider) => ipcRenderer.invoke('ai:save-api-key', value, provider),
    chat: (messages) => ipcRenderer.invoke('ai:chat', messages),
    getCapabilities: (model, provider) => ipcRenderer.invoke('ai:capabilities', model, provider),
    // Allegati della chat: percorsi scelti dall'utente (solo i tipi indicati), lettura di un file (immagine o PDF), normalizzazione di un'immagine in base64.
    pickAttachments: (types) => ipcRenderer.invoke('chat:pick-attachments', types),
    readAttachment: (path) => ipcRenderer.invoke('chat:read-attachment', path),
    prepareImage: (data) => ipcRenderer.invoke('chat:prepare-image', { data }),
    // Risposta in streaming: onEvent riceve { type: 'text' | 'thinking' | 'status' | 'usage', delta | text | input+output }; cancel() interrompe.
    chatStream: (messages, onEvent, options = {}) => {
      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
      const listener = (_event, payload) => { if (payload.requestId === requestId) onEvent(payload.event) }
      ipcRenderer.on('ai:stream', listener)
      const promise = ipcRenderer.invoke('ai:chat-stream', { requestId, messages, tools: options.tools, reasoningCap: options.reasoningCap, use: options.use, selection: options.selection, temperature: options.temperature }).then((result) => {
        if (result === null) throw new Error('Richiesta interrotta')
        return result
      }).finally(() => ipcRenderer.removeListener('ai:stream', listener))
      return { promise, cancel: () => ipcRenderer.invoke('ai:cancel', requestId) }
    },
  },
  // Documenti aperti dal sistema: quelli arrivati prima che il renderer fosse pronto, poi quelli successivi.
  takeExternalDocuments: () => ipcRenderer.invoke('document:take-external'),
  // Cartelle da aprire come progetto (voce del file manager, riga di comando).
  takeExternalProjects: () => ipcRenderer.invoke('project:take-external'),
  onExternalProject: (callback) => {
    const listener = (_event, directory) => callback(directory)
    ipcRenderer.on('project:external', listener)
    return () => ipcRenderer.removeListener('project:external', listener)
  },
  // Integrazione con il sistema: stato per piattaforma e attivazione (vedi system-integration.cjs).
  getIntegrationStatus: () => ipcRenderer.invoke('integration:status'),
  setMarkdownAssociation: (on) => ipcRenderer.invoke('integration:set-markdown', Boolean(on)),
  setFolderMenu: (on) => ipcRenderer.invoke('integration:set-folder-menu', Boolean(on)),
  openDefaultApps: () => ipcRenderer.invoke('integration:open-default-apps'),
  // Errori e avvisi del processo principale, da mostrare come notifiche: { level, message, detail }.
  onAppNotice: (callback) => {
    const listener = (_event, notice) => callback(notice)
    ipcRenderer.on('app:notice', listener)
    return () => ipcRenderer.removeListener('app:notice', listener)
  },
  onExternalDocument: (callback) => {
    const listener = (_event, document) => callback(document)
    ipcRenderer.on('document:external', listener)
    return () => ipcRenderer.removeListener('document:external', listener)
  },
  onAppCommand: (callback) => {
    const listener = (_event, command) => callback(command)
    ipcRenderer.on('app:command', listener)
    return () => ipcRenderer.removeListener('app:command', listener)
  },
  onDocumentCommand: (callback) => {
    const listener = (_event, command) => callback(command)
    ipcRenderer.on('document:command', listener)
    return () => ipcRenderer.removeListener('document:command', listener)
  },
})
