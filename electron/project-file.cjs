const { execFileSync } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { t } = require('./i18n.cjs')
const { writeFileAtomic } = require('./atomic-write.cjs')
const { ownerRoot, parentOwner, looseKey } = require('./project-owner.cjs')
const { cleanTemperature } = require('./temperature.cjs')
const { cleanModelChoice } = require('./model-choice.cjs')
const { owDir, isExternal, ensureGitignore } = require('./ow-location.cjs')

// Gruppi di strumenti dell'assistente che un progetto può accendere o spegnere (gli stessi delle impostazioni generali).
const TOOL_GROUPS = ['files', 'create', 'memory', 'notes', 'edit', 'ask', 'vision', 'web']
// Approvazione delle modifiche: '' = come nelle impostazioni generali, 'on' = approvate in automatico, 'off' = da rivedere.
const cleanAutoApprove = (value) => (value === 'on' || value === 'off' ? value : '')
// I passaggi con gli strumenti scelti dal progetto (ragionamento, limite, ripresa automatica): '' segue le impostazioni generali.
const cleanSteps = (value, min, max) => (Number(value) >= 1 ? Math.min(max, Math.max(min, Math.round(Number(value)))) : '')
const TOOL_LOOP = {
  toolReasoning: (value) => (['same', 'reduced', 'none'].includes(value) ? value : ''),
  maxToolSteps: (value) => cleanSteps(value, 1, 50),
  autoContinue: cleanAutoApprove,
  autoContinueSeconds: (value) => cleanSteps(value, 5, 300),
}
const toolLoopOf = (ai) => Object.fromEntries(Object.entries(TOOL_LOOP).map(([key, clean]) => [key, clean(ai?.[key])]))
// Solo le scelte esplicite del progetto: ciò che manca eredita le impostazioni generali.
const cleanTools = (value) => {
  const out = {}
  if (value && typeof value === 'object' && !Array.isArray(value)) for (const group of TOOL_GROUPS) if (typeof value[group] === 'boolean') out[group] = value[group]
  return out
}

const DIRECTORY_NAME = '.ow'
const FORMAT_VERSION = 1
const MAX_VERSIONS_PER_DOCUMENT = 100
const MAX_CONTEXT_CHARS = 20000

/**
 * La directory `.ow` nella radice del progetto contiene:
 *   project.json                         { name, ai: { language, documentLanguage, temperature }, options: { autoVersions, searchIndex, sharedKnowledge } }
 *   context.md                           contesto per l'assistente AI (testo libero)
 *   skills/<id>.md                       skill di scrittura del progetto (vedi skills-store.cjs); quelle attive di default in project.json → skills.active
 *   history/<documento>/index.json       metadati delle versioni di un documento
 *   history/<documento>/<id>.md          contenuto di ogni versione
 * `<documento>` è il percorso del file relativo alla `.ow` che lo possiede (la più vicina, vedi project-owner.cjs): per un file di un
 * sotto-progetto la cronologia sta nella `.ow` del sotto-progetto, qualunque progetto sia aperto.
 * Le chiavi sconosciute di project.json vengono conservate.
 */
const cleanLanguages = (value) => (Array.isArray(value) ? [...new Set(value.filter((item) => typeof item === 'string' && item))] : [])
// Azioni rapide del progetto: { actions: [{ id, label, prompt }], general } (`general`: mostrare anche quelle generali). Stesse misure di quelle generali.
const MAX_PROJECT_QUICK_ACTIONS = 12
function cleanQuickActions(value) {
  const saved = value && typeof value === 'object' ? value : {}
  const seen = new Set()
  const actions = []
  for (const item of Array.isArray(saved.actions) ? saved.actions : []) {
    const label = String(item?.label ?? '').trim().slice(0, 40)
    const prompt = String(item?.prompt ?? '').trim().slice(0, 2000)
    let id = /^[A-Za-z0-9_-]{1,40}$/.test(String(item?.id ?? '')) ? String(item.id) : `project-${Math.random().toString(36).slice(2, 10)}`
    if (!label || !prompt || seen.has(id)) continue
    seen.add(id)
    actions.push({ id, label, prompt })
    if (actions.length >= MAX_PROJECT_QUICK_ACTIONS) break
  }
  return { actions, general: saved.general !== false }
}

const cleanSkillIds = (value) => (Array.isArray(value) ? [...new Set(value.filter((item) => typeof item === 'string' && /^[a-z0-9][a-z0-9-]{0,59}$/.test(item)))].slice(0, 50) : [])

// `getMainPath`: cartella del progetto main, che tiene cronologia e note dei documenti fuori dal progetto aperto.
function createProjectFile({ getProjectPath, getMainPath = () => null }) {
  const root = () => {
    const project = getProjectPath()
    if (!project) throw new Error(t('No project open'))
    return owDir(project)
  }
  const settingsFile = () => path.join(root(), 'project.json')
  const contextFile = () => path.join(root(), 'context.md')
  const rootAt = (base) => owDir(base)

  // Su Windows il prefisso "." non nasconde la cartella: serve l'attributo Nascosto (idempotente, una volta per sessione).
  const hiddenRoots = new Set()
  // Vale solo per una `.ow` dentro il progetto: lì c'è anche il suo `.gitignore`.
  function ensureHidden(base = getProjectPath()) {
    if (!base || isExternal(base)) return
    ensureGitignore(base)
    if (process.platform !== 'win32') return
    const directory = owDir(base)
    if (hiddenRoots.has(directory) || !fs.existsSync(directory)) return
    hiddenRoots.add(directory)
    try { execFileSync('attrib', ['+H', directory], { windowsHide: true, timeout: 5000 }) } catch (error) { console.error('Impossibile nascondere .ow:', error.message) }
  }

  // Scrittura atomica: un crash a metà non lascia un file troncato.
  function writeAtomic(file, content, base) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    writeFileAtomic(file, content)
    ensureHidden(base)
  }

  // Un JSON corrotto blocca l'operazione: riscriverlo cancellerebbe il lavoro dell'utente.
  function readJson(file, fallback) {
    if (!fs.existsSync(file)) return fallback
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { throw new Error(t('{basename} is not valid JSON: fix it or remove it', { basename: path.basename(file) })) }
  }

  // `base`: cartella di un altro progetto (un sotto-progetto o un progetto sopra); senza, il progetto aperto.
  // Carattere dell'editor specifico del progetto (facoltativo): `font` è il tipo generico, `fontFamily` un carattere Google per nome. Vuoto = valgono le impostazioni generali.
  function cleanEditor(value) {
    const editor = value && typeof value === 'object' ? value : {}
    const name = typeof editor.fontFamily === 'string' ? editor.fontFamily.trim() : ''
    return {
      font: ['sans', 'serif', 'mono'].includes(editor.font) ? editor.font : '',
      fontFamily: name.length <= 80 && !/["';:{}<>\\\n]/.test(name) ? name : '',
      // Colore d'accento del progetto ('' = quello generale). Gli stessi valori di `accents` in src/appearance.js.
      accent: ['ash', 'violet', 'cyan', 'emerald', 'rose', 'amber'].includes(editor.accent) ? editor.accent : '',
    }
  }

  function readSettings(base) {
    const parsed = readJson(base ? path.join(rootAt(base), 'project.json') : settingsFile(), {})
    return {
      ...parsed,
      format: FORMAT_VERSION,
      name: typeof parsed.name === 'string' ? parsed.name : '',
      ai: { language: '', documentLanguage: '', ...(parsed.ai && typeof parsed.ai === 'object' ? parsed.ai : {}) },
      options: { autoVersions: true, searchIndex: true, sharedKnowledge: true, ...(parsed.options && typeof parsed.options === 'object' ? parsed.options : {}) },
      spellcheck: { languages: [], ...(parsed.spellcheck && typeof parsed.spellcheck === 'object' ? parsed.spellcheck : {}) },
      editor: cleanEditor(parsed.editor),
      quickActions: cleanQuickActions(parsed.quickActions),
      skills: { ...(parsed.skills && typeof parsed.skills === 'object' ? parsed.skills : {}), active: cleanSkillIds(parsed.skills?.active) },
    }
  }

  // Dove sta la cronologia di un documento: { base: cartella proprietaria della `.ow`, key: percorso relativo a base con "/" };
  // Un documento fuori dal progetto aperto sta nel progetto main (vedi looseKey); null solo senza progetto main.
  function locate(document) {
    if (!document) return null
    const project = getProjectPath()
    const resolved = path.resolve(document)
    if (project) {
      const relative = path.relative(project, resolved)
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
        const base = ownerRoot(project, resolved)
        return { base, key: path.relative(base, resolved).split(path.sep).join('/') }
      }
    }
    const main = getMainPath()
    return main ? { base: path.resolve(main), key: looseKey(resolved) } : null
  }

  const historyDirectory = ({ base, key }) => path.join(owDir(base), 'history', ...key.split('/'))
  const indexFile = (place) => path.join(historyDirectory(place), 'index.json')
  const readIndex = (place) => {
    const index = readJson(indexFile(place), [])
    if (!Array.isArray(index)) throw new Error(t('{basename} is not valid JSON: fix it or remove it', { basename: path.basename(indexFile(place)) }))
    return index
  }

  // Altri file di istruzioni per l'assistente: i .md nella radice di .ow (oltre a context.md), in ordine alfabetico.
  function readExtraContext(base) {
    const directory = base ? rootAt(base) : root()
    try {
      return fs.readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.md$/i.test(entry.name) && entry.name.toLowerCase() !== 'context.md')
        .map((entry) => entry.name)
        .sort((left, right) => left.localeCompare(right))
        .slice(0, 10)
        .map((name) => ({ name, text: fs.readFileSync(path.join(directory, name), 'utf8').slice(0, MAX_CONTEXT_CHARS) }))
    } catch { return [] }
  }

  function parentProject() {
    const project = getProjectPath()
    const parent = project ? parentOwner(project) : null
    return parent ? { path: parent, name: readSettings(parent).name || path.basename(parent) } : null
  }

  // Catena di `.ow` (dalla più esterna alla più vicina) per un solo documento, o per il progetto stesso se `document` è null.
  // Dentro il progetto aperto un sotto-progetto eredita dal padre, salvo `inherit: false`. Un progetto aperto da solo
  // (autonomo) risale oltre la propria radice solo se ha `inherit: true`.
  function chainBases(root, document) {
    const relative = document ? path.relative(root, path.resolve(document)) : ''
    const inside = document && relative && !relative.startsWith('..') && !path.isAbsolute(relative)
    let current = inside ? ownerRoot(root, document) : root
    const bases = []
    for (let guard = 0; guard < 16; guard += 1) {
      bases.unshift(current)
      if (current === root || readSettings(current).inherit === false) break
      current = ownerRoot(root, current)
    }
    if (bases[0] === root) {
      let top = root
      for (let guard = 0; guard < 5 && readSettings(top).inherit === true; guard += 1) {
        const parent = parentOwner(top)
        if (!parent) break
        bases.unshift(parent)
        top = parent
      }
    }
    return bases
  }

  /**
   * Contesto dell'assistente per i documenti che gli si mandano (uno, più d'uno, o nessuno = il progetto stesso): le `.ow` coinvolte
   * dalla più esterna alla più vicina. Con più documenti si uniscono le catene di ognuno.
   * Ogni voce: { path (relativo al progetto, '' per la radice, null se fuori dal progetto), name, context, extraContext, language, documentLanguage }.
   */
  function getContextChain(documents) {
    const project = getProjectPath()
    if (!project) return []
    const root = path.resolve(project)
    const list = (Array.isArray(documents) ? documents : [documents]).filter(Boolean)
    // Un documento fuori dal progetto aperto usa le istruzioni del progetto main (se il progetto aperto è il main, solo quelle).
    const main = getMainPath() ? path.resolve(getMainPath()) : null
    const isOutside = (document) => { const relative = path.relative(root, path.resolve(document)); return !relative || relative.startsWith('..') || path.isAbsolute(relative) }
    const chains = list.length ? list.map((document) => (isOutside(document) && main ? (main === root ? chainBases(root, null) : [main]) : chainBases(root, document))) : [chainBases(root, null)]
    const depth = (base) => {
      const relative = path.relative(root, base)
      if (!relative) return 0
      const parts = relative.split(path.sep)
      return relative.startsWith('..') ? -parts.filter((part) => part === '..').length : parts.length
    }
    const bases = [...new Set(chains.flat())].sort((a, b) => depth(a) - depth(b))
    return bases.map((base) => {
      const settings = readSettings(base)
      const contextPath = path.join(rootAt(base), 'context.md')
      const toProject = path.relative(root, base)
      return {
        path: toProject.startsWith('..') || path.isAbsolute(toProject) ? null : toProject.split(path.sep).join('/'),
        base,
        name: settings.name || path.basename(base),
        context: fs.existsSync(contextPath) ? fs.readFileSync(contextPath, 'utf8') : '',
        extraContext: readExtraContext(base),
        language: String(settings.ai.language || ''),
        documentLanguage: String(settings.ai.documentLanguage || ''),
        activeSkills: settings.skills.active,
      }
    })
  }

  function getSettings() {
    if (!getProjectPath()) return { available: false }
    const settings = readSettings()
    const context = fs.existsSync(contextFile()) ? fs.readFileSync(contextFile(), 'utf8') : ''
    return {
      available: true,
      exists: fs.existsSync(root()),
      path: root(),
      project: getProjectPath(),
      external: isExternal(getProjectPath()),
      name: settings.name,
      // Sopra questo progetto c'è un altro progetto (`.ow`)? Se sì, si può scegliere di ereditarne il contesto.
      parent: parentProject(),
      inherit: settings.inherit === true,
      ai: { context, extraContext: readExtraContext(), language: String(settings.ai.language || ''), documentLanguage: String(settings.ai.documentLanguage || ''), temperature: cleanTemperature(settings.ai.temperature), autoApprove: cleanAutoApprove(settings.ai.autoApprove), webIsolation: cleanAutoApprove(settings.ai.webIsolation), ...toolLoopOf(settings.ai), tools: cleanTools(settings.ai.tools), model: cleanModelChoice(settings.ai.model) },
      options: { autoVersions: settings.options.autoVersions !== false, searchIndex: settings.options.searchIndex !== false, sharedKnowledge: settings.options.sharedKnowledge !== false },
      spellcheck: { languages: cleanLanguages(settings.spellcheck.languages) },
      editor: cleanEditor(settings.editor),
      quickActions: cleanQuickActions(settings.quickActions),
      skills: { active: settings.skills.active },
    }
  }

  // `skills` è facoltativo: chi non lo passa (es. la copia del contesto) lascia intatte le skill attive.
  function saveSettings({ name, ai, options, spellcheck, inherit, skills, editor } = {}) {
    const settings = readSettings()
    if (inherit !== undefined) settings.inherit = Boolean(inherit)
    settings.name = String(name || '').slice(0, 200)
    settings.ai = { ...settings.ai, language: String(ai?.language || '').slice(0, 50), documentLanguage: String(ai?.documentLanguage || '').slice(0, 50) }
    // Come `skills` e `editor`: chi non lo passa (es. la copia del contesto) lascia intatta la temperatura.
    if (ai && 'temperature' in ai) settings.ai.temperature = cleanTemperature(ai.temperature)
    // Idem per l'approvazione delle modifiche e per gli strumenti dell'assistente.
    if (ai && 'autoApprove' in ai) settings.ai.autoApprove = cleanAutoApprove(ai.autoApprove)
    // Isolamento web delle schede degli agenti: '' segue le impostazioni generali, 'on'/'off' è la scelta del progetto.
    if (ai && 'webIsolation' in ai) settings.ai.webIsolation = cleanAutoApprove(ai.webIsolation)
    for (const [key, clean] of Object.entries(TOOL_LOOP)) if (ai && key in ai) settings.ai[key] = clean(ai[key])
    if (ai && 'tools' in ai) settings.ai.tools = cleanTools(ai.tools)
    // Anche la scelta del modello si salva da sola (setModelChoice): il modulo delle impostazioni non la porta con sé.
    if (ai && 'model' in ai) settings.ai.model = cleanModelChoice(ai.model)
    // Come `skills` e `editor`: chi non passa `searchIndex` (es. la copia del contesto) lascia intatta la scelta sull'indice di ricerca.
    settings.options = { ...settings.options, autoVersions: options?.autoVersions !== false }
    if (options && 'searchIndex' in options) settings.options.searchIndex = options.searchIndex !== false
    // Le vecchie versioni avevano anche `semanticSearch` (la ricerca per significato si decide ora solo in Impostazioni → Modelli locali): chi lo trova nel file lo toglie.
    delete settings.options.semanticSearch
    // Idem per la conoscenza condivisa: acceso salvo che il progetto scelga di restare fuori dalle ricerche degli altri progetti.
    if (options && 'sharedKnowledge' in options) settings.options.sharedKnowledge = options.sharedKnowledge !== false
    settings.spellcheck = { ...settings.spellcheck, languages: cleanLanguages(spellcheck?.languages) }
    if (skills !== undefined) settings.skills = { ...settings.skills, active: cleanSkillIds(skills?.active) }
    if (editor !== undefined) settings.editor = cleanEditor(editor)
    writeAtomic(settingsFile(), JSON.stringify(settings, null, 2))
    writeAtomic(contextFile(), String(ai?.context || '').slice(0, MAX_CONTEXT_CHARS))
    return getSettings()
  }

  // Il modello AI scelto per il progetto (null = valgono le impostazioni generali).
  function getModelChoice() {
    if (!getProjectPath()) return null
    try { return cleanModelChoice(readSettings().ai.model) } catch { return null }
  }

  function setModelChoice(choice) {
    const settings = readSettings()
    const clean = cleanModelChoice(choice)
    if (clean) settings.ai.model = clean
    else delete settings.ai.model
    writeAtomic(settingsFile(), JSON.stringify(settings, null, 2))
    return clean
  }

  // Approvazione delle modifiche e strumenti dell'assistente: si salvano da soli (dalla chat), senza toccare il resto delle impostazioni.
  function setAiOptions({ autoApprove, tools } = {}) {
    const settings = readSettings()
    if (autoApprove !== undefined) settings.ai.autoApprove = cleanAutoApprove(autoApprove)
    if (tools !== undefined) settings.ai.tools = cleanTools(tools)
    writeAtomic(settingsFile(), JSON.stringify(settings, null, 2))
    return { autoApprove: cleanAutoApprove(settings.ai.autoApprove), tools: cleanTools(settings.ai.tools) }
  }

  // Azioni rapide del progetto: si salvano da sole, senza toccare il resto delle impostazioni.
  function setQuickActions(value) {
    const settings = readSettings()
    settings.quickActions = cleanQuickActions(value)
    writeAtomic(settingsFile(), JSON.stringify(settings, null, 2))
    return settings.quickActions
  }

  // Skill attive di default: si salvano da sole, senza toccare il resto delle impostazioni.
  function setActiveSkills(active) {
    const settings = readSettings()
    settings.skills = { ...settings.skills, active: cleanSkillIds(active) }
    writeAtomic(settingsFile(), JSON.stringify(settings, null, 2))
    return settings.skills.active
  }

  // Da chiamare all'apertura del progetto: crea .ow con i file di base se mancano, lo nasconde e lascia intatto quanto esiste già.
  function initialize({ inherit } = {}) {
    if (!getProjectPath()) return
    fs.mkdirSync(root(), { recursive: true })
    if (!fs.existsSync(settingsFile())) {
      writeAtomic(settingsFile(), JSON.stringify({ format: FORMAT_VERSION, name: '', ...(inherit === undefined ? {} : { inherit }), ai: { language: '' }, options: { autoVersions: true } }, null, 2))
    }
    if (!fs.existsSync(contextFile())) writeAtomic(contextFile(), '')
    ensureHidden()
  }

  // Rinomina/sposta la cronologia di un file o di una cartella insieme all'elemento, così non resta orfana.
  // Se l'elemento passa da un progetto a un altro (cambia la `.ow` proprietaria) la cronologia lo segue nella nuova `.ow`.
  function moveHistory(from, to) {
    const source = locate(from)
    const target = locate(to)
    if (!source || !target) return false
    const sourceDirectory = historyDirectory(source)
    const destination = historyDirectory(target)
    if (!fs.existsSync(sourceDirectory) || fs.existsSync(destination)) return false
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    try {
      fs.renameSync(sourceDirectory, destination)
    } catch (error) {
      if (error.code !== 'EXDEV') throw error
      fs.cpSync(sourceDirectory, destination, { recursive: true })
      fs.rmSync(sourceDirectory, { recursive: true, force: true })
    }
    ensureHidden(target.base)
    return true
  }

  // Le versioni automatiche seguono le impostazioni del progetto che possiede il documento.
  // L'indice di ricerca per rilevanza è attivo salvo che il progetto lo spenga (options.searchIndex = false).
  const searchIndexEnabled = (base) => readSettings(base).options.searchIndex !== false
  // Gli altri progetti possono cercare qui (e leggere i file in sola lettura): acceso salvo scelta contraria, e solo con l'indice acceso.
  const sharedKnowledgeEnabled = (base) => { const { options } = readSettings(base); return options.searchIndex !== false && options.sharedKnowledge !== false }
  const autoVersionsEnabled = (document) => {
    const base = document ? locate(document)?.base : getProjectPath()
    return Boolean(base) && readSettings(base).options.autoVersions !== false
  }

  function addVersion(document, markdown, { label = '', auto = false, required = false } = {}) {
    const place = locate(document)
    if (!place && required) throw new Error('History is unavailable')
    if (!place) return null
    const index = readIndex(place)
    const last = index.at(-1)
    // A required copy must survive eviction of automatic versions.
    if (last && !label && !(required && last.auto)) {
      try { if (fs.readFileSync(path.join(historyDirectory(place), `${last.id}.md`), 'utf8') === markdown) return null } catch {}
    }
    const id = crypto.randomUUID()
    writeAtomic(path.join(historyDirectory(place), `${id}.md`), markdown, place.base)
    index.push({ id, at: new Date().toISOString(), label: String(label).slice(0, 120), auto, size: markdown.length })
    // Oltre il limite si scartano prima le versioni automatiche più vecchie, poi le più vecchie in assoluto.
    while (index.length > MAX_VERSIONS_PER_DOCUMENT) {
      const position = index.findIndex((item) => item.auto)
      const [removed] = index.splice(position === -1 ? 0 : position, 1)
      fs.rmSync(path.join(historyDirectory(place), `${removed.id}.md`), { force: true })
    }
    writeAtomic(indexFile(place), JSON.stringify(index, null, 2), place.base)
    return id
  }

  function listVersions(document) {
    const place = locate(document)
    if (!place) return { available: false, versions: [] }
    return { available: true, versions: readIndex(place).slice().reverse() }
  }

  function getVersion(document, id) {
    const place = locate(document)
    // L'id deve esistere nell'indice: così non si può uscire dalla cartella della cronologia.
    if (!place || !readIndex(place).some((item) => item.id === id)) throw new Error(t('Version not found'))
    return fs.readFileSync(path.join(historyDirectory(place), `${id}.md`), 'utf8')
  }

  function deleteVersion(document, id) {
    const place = locate(document)
    if (!place) return false
    const index = readIndex(place)
    if (!index.some((item) => item.id === id)) return false
    fs.rmSync(path.join(historyDirectory(place), `${id}.md`), { force: true })
    const remaining = index.filter((item) => item.id !== id)
    if (remaining.length) writeAtomic(indexFile(place), JSON.stringify(remaining, null, 2), place.base)
    else fs.rmSync(historyDirectory(place), { recursive: true, force: true })
    return true
  }

  // Temperatura del progetto aperto ('' = nessuna scelta). Non lancia: un project.json illeggibile non deve bloccare la chat.
  function getTemperature() {
    try { return getProjectPath() ? cleanTemperature(readSettings().ai.temperature) : '' } catch { return '' }
  }

  return { directoryName: DIRECTORY_NAME, initialize, moveHistory, getSettings, getTemperature, getModelChoice, setModelChoice, getContextChain, saveSettings, setQuickActions, setAiOptions, setActiveSkills, autoVersionsEnabled, searchIndexEnabled, sharedKnowledgeEnabled, addVersion, listVersions, getVersion, deleteVersion }
}

module.exports = { createProjectFile }
