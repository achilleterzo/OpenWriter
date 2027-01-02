import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import ActivityBar, { sideTabs } from './components/ActivityBar.jsx'
import AiChatPanel from './components/AiChatPanel.jsx'
import BrowserPane from './components/BrowserPane.jsx'
import ImagePane from './components/ImagePane.jsx'
import TextPane from './components/TextPane.jsx'
import { getPreference, setPreference } from './lib/preferences.js'
import { webIsolationNow } from './lib/webIsolation.js'
import { isImageFile } from './lib/imagePaths.js'
import ContextMenu, { ContextMenuContext, modKey } from './components/ContextMenu.jsx'
import DocumentPane from './components/DocumentPane.jsx'
import FileExplorer from './components/FileExplorer.jsx'
import HistoryPanel from './components/HistoryPanel.jsx'
import { aiCheckRequest } from './lib/aiCheck.js'
import NotesPanel from './components/NotesPanel.jsx'
import BookmarksPanel from './components/BookmarksPanel.jsx'
import ProjectsPanel from './components/ProjectsPanel.jsx'
import ProjectsHome from './components/ProjectsHome.jsx'
import MemoryPanel from './components/MemoryPanel.jsx'
import WebReferencesPanel from './components/WebReferencesPanel.jsx'
import { WEB_REFERENCES_CHANGED } from './lib/webReferences.js'
import WorkspaceSelector from './components/WorkspaceSelector.jsx'
import AboutDialog from './components/AboutDialog.jsx'
import ExportDocumentsDialog from './components/ExportDocumentsDialog.jsx'
import BrowserAuthDialog from './components/BrowserAuthDialog.jsx'
import { detachedEditor, runExportCommand } from './lib/documentExport.js'
import FirstRunModelsDialog from './components/FirstRunModelsDialog.jsx'
import { SettingsActionsContext } from './components/SettingsActions.jsx'
import { useDialogs } from './components/Dialogs.jsx'
import { acceptAll, getPending, serializePending, trackEdit } from './lib/pendingChangesExtension.js'
import { applyExternalMerge, mergeExternalChange } from './lib/externalChanges.js'
import OutlinePanel from './components/OutlinePanel.jsx'
import AnchorsPanel from './components/AnchorsPanel.jsx'
import ToastHost from './components/ToastHost.jsx'
import IndexProgress from './components/IndexProgress.jsx'
import TextFormatStatus from './components/TextFormatStatus.jsx'
import { notify } from './lib/toasts.js'
import { saveResult } from './lib/documentSave.js'
import PanelResizer from './components/PanelResizer.jsx'
import SettingsScreen from './components/SettingsScreen.jsx'
import ProjectSettings from './components/ProjectSettings.jsx'
import TabBar from './components/TabBar.jsx'
import useDocumentFileCommands from './hooks/useDocumentFileCommands.js'
import { setAnnotations } from './lib/annotationExtension.js'
import { setBookmarks } from './lib/bookmarkExtension.js'
import { findFragmentTarget } from './lib/bookmarkLinks.js'
import { foldText, noteIsShown } from './lib/anchoring.js'
import { relativeToProject } from './lib/aiTools.js'
import { handleMcpRequest } from './lib/mcpRequests.js'
import InfoPanel from './components/InfoPanel.jsx'
import { isInsidePath, samePath, instructionPath } from './lib/pathCompare.js'
import { selectedText } from './lib/selectionText.js'
import { PANELS, clampWidth, fitLayout, loadLayout, maxWidthFor, saveLayout } from './lib/layout.js'
import { AFTER_LANGUAGE_RELOAD_KEY, t } from './i18n/index.js'
import { setProjectEditor, updateAppearance } from './appearance.js'
import { getUpdateSchedule, scheduleOf, subscribeUpdateSchedule } from './lib/updateSchedule.js'

const electronAPI = window.electronAPI
const SAVE_DELAY_MS = 500
const baseName = (filePath) => filePath.split(/[\\/]/).filter(Boolean).at(-1) || filePath

// Riporta un percorso sotto il nuovo nome quando un file o una cartella viene rinominato.
const remapPath = (value, from, to) => {
  if (!value) return value
  if (value === from) return to
  return value.startsWith(`${from}\\`) || value.startsWith(`${from}/`) ? to + value.slice(from.length) : value
}
// Ordine stabile con le schede fissate davanti a tutte le altre.
const keepPinnedFirst = (list) => [...list.filter((tab) => tab.pinned), ...list.filter((tab) => !tab.pinned)]
// Confronto di versioni "1.2.3": positivo se left è più recente di right.
const compareVersions = (left, right) => {
  const parse = (value) => String(value || '').replace(/^v/i, '').split('.').map((part) => Number.parseInt(part, 10) || 0)
  const a = parse(left)
  const b = parse(right)
  for (let index = 0; index < 3; index += 1) { const difference = (a[index] || 0) - (b[index] || 0); if (difference) return difference }
  return 0
}
const isInside = (value, directory) => Boolean(value) && (samePath(value, directory) || isInsidePath(value, directory))

let untitledCounter = 0
// Un Markdown molto grande non si apre nell'editor: costruire il documento (e tutto ciò che lo segue a ogni modifica) per decine di MB blocca l'app per minuti.
// Si apre come anteprima in sola lettura, con l'inizio del testo; l'avviso sopra il documento permette di aprirlo comunque per intero.
const LARGE_DOCUMENT_CHARS = 1_500_000
// Da qui in su l'apertura nell'editor si nota: si mostra il riquadro di attesa.
const HEAVY_DOCUMENT_CHARS = 150_000
const PREVIEW_CHARS = 400_000

// L'inizio del testo, tagliato a fine paragrafo (e chiudendo un eventuale blocco di codice rimasto aperto).
function previewOf(markdown) {
  const cut = markdown.lastIndexOf('\n\n', PREVIEW_CHARS)
  const head = markdown.slice(0, cut > PREVIEW_CHARS / 2 ? cut : PREVIEW_CHARS)
  return (head.match(/^\s*(```|~~~)/gm) || []).length % 2 ? `${head}\n\n\`\`\`` : head
}

// Un salvataggio fatto da qui scatena la sorveglianza della cartella: per questo tempo quel documento non si rilegge dal disco.
const OWN_SAVE_QUIET_MS = 2500
// Oltre questa lunghezza la base della fusione non si salva nella sessione con la bozza (raddoppierebbe un file enorme): quel documento, ripristinato, non ha base.
const SYNCED_SESSION_MAX_CHARS = 2_000_000
const ownSaveTimes = new Map()

// Dopo un salvataggio: il testo dell'editor è cambiato mentre si scriveva il file? Allora la scheda non va segnata come salvata.
// → null se è ancora quello scritto, altrimenti { savedDoc } (il testo che sta nel file, riferimento per tornare a «non modificata»).
function changedDuring(latest, id, markdown, savedDoc) {
  const editor = latest.current.editors[id]
  if (!editor || editor.isDestroyed || editor.state.doc.eq(savedDoc)) return null
  return editor.getMarkdown() === markdown ? null : { savedDoc }
}

function createTab(document = null, id = crypto.randomUUID()) {
  if (!document) {
    untitledCounter += 1
    return { id, filePath: null, sourcePath: null, untitled: untitledCounter, title: t('Untitled {untitledCounter}', { untitledCounter }), content: '', contentType: 'html', dirty: false }
  }
  // Anteprima di un Markdown molto grande: sola lettura, e mai risalvabile (contiene solo l'inizio del file).
  if (document.format === 'markdown' && !document.full && String(document.content).length > LARGE_DOCUMENT_CHARS) {
    return { id, filePath: null, sourcePath: document.filePath, title: baseName(document.filePath), content: previewOf(String(document.content)), contentType: 'markdown', dirty: false, readOnly: true, largeFile: { chars: String(document.content).length } }
  }
  // Solo i Markdown si possono risalvare nello stesso file: DOCX e PDF diventano nuovi documenti.
  const savable = document.format === 'markdown'
  return { id, filePath: savable ? document.filePath : null, sourcePath: document.filePath, title: baseName(document.filePath), content: document.content, contentType: document.contentType, dirty: false, ...(savable && typeof document.content === 'string' ? { synced: document.content } : {}), ...(document.convertTo ? { convertTo: document.convertTo } : {}), ...(document.readOnly ? { readOnly: true } : {}) }
}

// La scheda del browser non è un documento: non ha editor, file né bozze, e non viene salvata nella sessione.
const createBrowserTab = (initialUrl) => ({ id: crypto.randomUUID(), kind: 'browser', title: t('Browser'), filePath: null, sourcePath: null, dirty: false, ...(initialUrl ? { initialUrl } : {}) })
// Le schede del browser e delle immagini non hanno editor né file da salvare: non sono documenti.
const createImageTab = (imagePath) => ({ id: crypto.randomUUID(), kind: 'image', title: baseName(imagePath), imagePath, filePath: null, sourcePath: null, dirty: false })
// Il lettore testuale: un file di testo qualsiasi, letto e salvato com'è. Non è un documento (niente editor, note, cronologia né assistente): ha una scheda propria.
const createTextTab = (file, id = crypto.randomUUID()) => ({ id, kind: 'text', title: baseName(file.filePath), textPath: file.filePath, text: file.content, savedText: file.content, eol: file.eol === 'crlf' ? 'crlf' : 'lf', bom: Boolean(file.bom), encoding: file.encoding || 'utf8', savedEol: file.eol === 'crlf' ? 'crlf' : 'lf', savedBom: Boolean(file.bom), savedEncoding: file.encoding || 'utf8', filePath: null, sourcePath: null, dirty: false })
const DOCUMENT_FILE = /\.(md|markdown|mdown|docx|pdf)$/i
const isDocument = (tab) => tab && tab.kind !== 'browser' && tab.kind !== 'image' && tab.kind !== 'text'
// Una scheda fissata chiusa resta al suo posto senza documento caricato (con il pulsante "Apri"): non ha editor.
const isLive = (tab) => isDocument(tab) && !tab.closed
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
// La scheda di lavoro degli agenti MCP si chiude da sola dopo questo tempo senza chiamate (un agente esterno non ha una «fine risposta»).
const MCP_BROWSER_IDLE_MS = 10 * 60 * 1000
// Percorso assoluto (Windows, di rete o POSIX): l'assistente lo usa per i documenti aperti fuori dal progetto.
const isAbsolutePath = (value) => /^([A-Za-z]:[\\/]|\\\\|\/)/.test(String(value || ''))

// Ricostruisce le schede dalla sessione salvata: le bozze tornano dal testo salvato, gli altri file dal disco.
async function restoreTabs(session) {
  const tabs = []
  // Con almeno una scheda fissata, alla riapertura restano solo le fissate e le bozze (testo non salvato): le altre si riaprono dal file quando servono.
  const anyPinned = (session?.tabs || []).some((saved) => saved.pinned)
  for (const saved of session?.tabs || []) {
    if (anyPinned && !saved.pinned && saved.markdown === undefined && !saved.pending) continue
    if (saved.closed && saved.pinned && saved.sourcePath) {
      tabs.push({ id: saved.id, filePath: saved.filePath, sourcePath: saved.sourcePath, title: saved.title, content: '', contentType: 'markdown', dirty: false, pinned: true, closed: true })
      continue
    }
    try {
      // Il numero dei documenti senza titolo è un dato salvato, non si ricava dal titolo (che può cambiare con la lingua).
      if (Number.isInteger(saved.untitled)) untitledCounter = Math.max(untitledCounter, saved.untitled)
      if (saved.markdown !== undefined) {
        tabs.push({ id: saved.id, filePath: saved.filePath, sourcePath: saved.sourcePath, untitled: saved.untitled, title: saved.title, content: saved.markdown, contentType: 'markdown', dirty: Boolean(saved.dirty), ...(typeof saved.synced === 'string' ? { synced: saved.synced } : {}), pinned: Boolean(saved.pinned), ...(saved.aiScore ? { aiScore: saved.aiScore } : {}), ...(saved.pending ? { pending: saved.pending } : {}) })
      } else if (saved.sourcePath) {
        tabs.push({ ...createTab({ ...(await electronAPI.reopenDocument(saved.sourcePath)), ...(saved.readOnly ? { readOnly: true } : {}) }, saved.id), pinned: Boolean(saved.pinned), ...(saved.aiScore ? { aiScore: saved.aiScore } : {}), ...(saved.pending ? { pending: saved.pending } : {}) })
      }
    } catch (error) {
      console.warn('Scheda non ripristinata', saved?.title, error)
    }
  }
  const result = tabs.length ? tabs : [createTab()]
  // Le schede del browser tornano dove stavano, alla pagina in cui erano.
  for (const saved of [...(Array.isArray(session?.browser) ? session.browser : [])].sort((left, right) => left.index - right.index)) {
    if (typeof saved?.id !== 'string') continue
    const url = /^https?:\/\//i.test(saved.url) ? saved.url : ''
    result.splice(Math.min(Math.max(Number(saved.index) || 0, 0), result.length), 0, { ...createBrowserTab(), id: saved.id, title: String(saved.title || t('Browser')), initialUrl: url, ...(saved.pinned ? { pinned: true } : {}) })
  }
  // Le schede del lettore testuale: rilette dal file, o con la bozza non salvata che avevano.
  for (const saved of [...(Array.isArray(session?.texts) ? session.texts : [])].sort((left, right) => left.index - right.index)) {
    if (typeof saved?.id !== 'string' || typeof saved.path !== 'string') continue
    try {
      const draft = typeof saved.draft === 'string'
      const file = draft ? { filePath: saved.path, content: saved.draft, eol: saved.eol, bom: saved.bom, encoding: saved.encoding } : await electronAPI.openTextFile(saved.path)
      const tab = createTextTab(file, saved.id)
      // Di una bozza non si sa com'è il file sul disco: conta come modificata finché non si salva.
      result.splice(Math.min(Math.max(Number(saved.index) || 0, 0), result.length), 0, draft ? { ...tab, savedText: null, dirty: true } : tab)
    } catch (error) {
      console.warn('Scheda di testo non ripristinata', saved?.title, error)
    }
  }
  return result
}

export default function App() {
  const reportBackupFailure = () => {
    notify('warning', t('Could not preserve the outside version; the file was not changed'))
    setStatus(t('Could not preserve the outside version; the file was not changed'))
  }
  const [ready, setReady] = useState(false)
  const [tabs, setTabs] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [editors, setEditors] = useState({})
  const [project, setProject] = useState(null)
  // Progetto "main" (nei dati dell'app): area di lavoro dell'assistente quando nessun progetto è aperto.
  const [mainProject, setMainProject] = useState(null)
  const workspaceRoot = project || mainProject
  const [sideTab, setSideTabState] = useState('files')
  // La Home (rete dei progetti e ricerca) è un modo dell'area centrale, non del pannello: resta anche con il pannello laterale chiuso (come il documento resta
  // con il pannello dei file chiuso). Si entra scegliendo la scheda Progetti e se ne esce scegliendo un'altra scheda; chiudere il pannello non la cambia.
  const [homeMode, setHomeMode] = useState(false)
  // Il posto a destra del titolo del pannello laterale per le azioni del pannello (SettingsActions.jsx).
  const [sideActions, setSideActions] = useState(null)
  const sideTabRef = useRef('files')
  const setSideTab = useCallback((value) => {
    const next = typeof value === 'function' ? value(sideTabRef.current) : value
    sideTabRef.current = next
    setSideTabState(next)
    if (next) setHomeMode(next === 'projects')
  }, [])
  // Cambia quando una pagina web si aggiunge ai riferimenti del progetto o se ne toglie una (stellina del browser, pannello «Riferimenti web»).
  const [webRefsVersion, setWebRefsVersion] = useState(0)
  // Anche l'assistente o un agente (MCP) salvano e rinfrescano pagine: pannello e stellina si aggiornano.
  useEffect(() => {
    const refresh = () => setWebRefsVersion((value) => value + 1)
    window.addEventListener(WEB_REFERENCES_CHANGED, refresh)
    return () => window.removeEventListener(WEB_REFERENCES_CHANGED, refresh)
  }, [])
  const [expandedPaths, setExpandedPaths] = useState(() => new Set())
  const [explorerRefresh, setExplorerRefresh] = useState(0)
  // Cambia quando le modifiche dell'assistente da rivedere vengono accettate o rifiutate: serve a ridisegnare il pulsante "Salva tutto".
  const [, setPendingTick] = useState(0)
  const [memoryVersion, setMemoryVersion] = useState(0)
  const [memoryPending, setMemoryPending] = useState(0)
  const [historyVersion, setHistoryVersion] = useState(0)
  const [status, setStatus] = useState('')
  const [screen, setScreen] = useState(() => {
    try {
      if (sessionStorage.getItem(AFTER_LANGUAGE_RELOAD_KEY)) { sessionStorage.removeItem(AFTER_LANGUAGE_RELOAD_KEY); return 'settings' }
    } catch { /* sessionStorage non disponibile */ }
    return 'editor'
  })
  // Scheda con cui si aprono le impostazioni: Generale, salvo dall'ingranaggio dell'assistente (IA).
  const [settingsSection, setSettingsSection] = useState('general')
  // Le impostazioni del progetto aperto (menu «Progetto») e il comando del menu per l'albero dei file, consegnato quando l'albero c'è (vedi FileExplorer).
  const [projectSettingsOpen, setProjectSettingsOpen] = useState(false)
  const [explorerCommand, setExplorerCommand] = useState(null)
  // Note mostrate: 'open' (predefinito) | 'all' | 'mine' (scritte dall'utente) | 'none' (nascoste). Vale per l'elenco e per le evidenziazioni nel testo.
  const [noteView, setNoteViewState] = useState(() => { const saved = getPreference('openwriter.noteView'); return ['open', 'all', 'mine', 'none'].includes(saved) ? saved : 'open' })
  const setNoteView = (value) => { setNoteViewState(value); setPreference('openwriter.noteView', value) }
  const [noteSearch, setNoteSearch] = useState('')
  const [aboutOpen, setAboutOpen] = useState(false)
  // Prima configurazione dei modelli locali: una sola volta, e solo se nessun pacchetto è già scaricato (chi li ha già non viene disturbato).
  const [modelsIntroOpen, setModelsIntroOpen] = useState(false)
  const closeModelsIntro = () => { setModelsIntroOpen(false); setPreference('openwriter.localModelsIntro', 'done') }
  const [aboutCheck, setAboutCheck] = useState(false)
  const [appVersion, setAppVersion] = useState('')
  const [updateRelease, setUpdateRelease] = useState(null)
  const [updateNoticeVisible, setUpdateNoticeVisible] = useState(false)
  const openSettings = (section = 'general') => { setSettingsSection(section); setScreen('settings') }
  const [assistantOpen, setAssistantOpen] = useState(false)
  // Documenti nel contesto della chat: il documento attivo (di default sì) e gli altri aperti, "pinnati" per id di scheda.
  const [contextPins, setContextPins] = useState({ attachedId: null, pinnedIds: [] })
  const [chatRequest, setChatRequest] = useState(null)
  // Operazione lunga in corso (apertura o conversione di un file molto grande): il testo da mostrare nel riquadro di attesa.
  const [largeLoading, setLargeLoading] = useState(null)
  const [conversationId, setConversationId] = useState(null)
  const [settingsVersion, setSettingsVersion] = useState(0)
  const [dataDirectory, setDataDirectory] = useState('')
  // Un'altra finestra ha cambiato le impostazioni generali: si rileggono come dopo una modifica fatta qui.
  useEffect(() => electronAPI?.onSettingsChanged?.(() => setSettingsVersion((value) => value + 1)), [])
  // Cambia quando l'elenco dei progetti cambia (tolto, spostato, rinominato): la Home ricarica il grafo.
  const [projectsVersion, setProjectsVersion] = useState(0)
  // Cambia lo spazio di lavoro (o i suoi membri): la Home ricarica il grafo; l'elenco dei progetti si rilegge da sé.
  // La memoria globale visibile dipende dallo spazio: si rilegge anche lei.
  useEffect(() => (electronAPI?.onWorkspacesChanged ? electronAPI.onWorkspacesChanged(() => { setProjectsVersion((value) => value + 1); setMemoryVersion((value) => value + 1) }) : undefined), [])
  const [notes, setNotes] = useState([])
  const [notesVersion, setNotesVersion] = useState(0)
  // Segnalibri del documento di contesto (ancore con nome: link `file#nome`, punti da far notare all'assistente).
  const [bookmarks, setBookmarksState] = useState([])
  const [bookmarksVersion, setBookmarksVersion] = useState(0)
  const [activeBookmarkId, setActiveBookmarkId] = useState(null)
  const [findRequest, setFindRequest] = useState({ nonce: 0, replace: false })
  const [contextMenu, setContextMenu] = useState(null)
  const [layout, setLayout] = useState(loadLayout)
  const [windowWidth, setWindowWidth] = useState(window.innerWidth)
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const [activeNoteId, setActiveNoteId] = useState(null)
  const browserControllers = useRef(new Map())
  const lastDocumentId = useRef(null)
  const lastBrowserId = useRef(null)
  // Schede del browser aperte dall'assistente/agenti: se ne riusa una sola e si chiudono a fine risposta. `previous`: la scheda che l'utente aveva davanti.
  // Le schede del browser dell'assistente (`ids`) sono sue: ci naviga solo lì. Quelle dell'utente le può leggere e vedere, mai usare per navigare.
  // `touched`: schede che ha portato in primo piano; `previous`: quella che l'utente aveva davanti.
  const agentBrowsers = useRef({ ids: new Set(), previous: null, touched: new Set() })
  // La scheda di lavoro degli agenti MCP (navigazione web dal server MCP): nascosta, tutta loro, separata da quelle dell'assistente; `timer` la chiude dopo un po' senza uso.
  const mcpBrowser = useRef({ id: null, timer: null })

  // Le schede documento si montano (e costruiscono il loro editor) solo quando si guardano la prima volta, o se hanno modifiche da conservare: riaprire un progetto
  // con molte schede pesanti non le costruisce tutte insieme.
  const mountedTabs = useRef(new Set())
  // Il testo delle schede del lettore testuale sta nel loro campo: l'applicazione lo chiede quando serve (salvare, sessione) tramite questo registro.
  const textBuffers = useRef(new Map())
  const registerTextBuffer = useCallback((id, api) => {
    if (api) textBuffers.current.set(id, api)
    else textBuffers.current.delete(id)
  }, [])
  const [textLineNumbers, setTextLineNumbers] = useState(() => { try { return localStorage.getItem('openwriter.textLineNumbers') !== 'off' } catch { return true } })
  const toggleTextLineNumbers = useCallback(() => {
    setTextLineNumbers((current) => {
      try { localStorage.setItem('openwriter.textLineNumbers', current ? 'off' : 'on') } catch { /* la preferenza vale solo per questa sessione */ }
      return !current
    })
  }, [])
  const activeTab = tabs.find((tab) => tab.id === activeId) || tabs[0]
  if (isLive(activeTab)) lastDocumentId.current = activeTab.id
  if (activeTab) mountedTabs.current.add(activeTab.id)
  // Il documento "di contesto" è quello attivo, oppure l'ultimo usato quando in primo piano c'è il browser.
  const contextTab = isLive(activeTab) ? activeTab : tabs.find((tab) => tab.id === lastDocumentId.current && isLive(tab)) || tabs.find(isLive) || tabs.find(isDocument)

  // Gli ultimi valori restano in un ref: serve a salvare la sessione anche dai timer e da beforeunload.
  const latest = useRef({})
  const openProjectRef = useRef(null)
  latest.current = { openProject: (directory, options) => openProjectRef.current?.(directory, options), ready, tabs, activeId, editors, project, sideTab, expandedPaths, assistantOpen, conversationId, contextPins, contextTabId: contextTab?.id, dataDirectory }
  const saveTimer = useRef(null)

  const buildSession = useCallback(() => {
    const { tabs: currentTabs, activeId: currentActive, editors: currentEditors, sideTab: currentSide, expandedPaths: currentExpanded } = latest.current
    return {
      activeId: currentTabs.some((tab) => tab.id === currentActive && isDocument(tab)) ? currentActive : latest.current.contextTabId,
      sideTab: currentSide,
      expanded: [...currentExpanded],
      assistantOpen: latest.current.assistantOpen,
      conversationId: latest.current.conversationId,
      chatContext: { pinnedIds: latest.current.contextPins.pinnedIds.filter((id) => currentTabs.some((tab) => tab.id === id)) },
      // Schede del browser: indirizzo attuale e posizione tra le schede. Si riaprono alla pagina dov'erano (non la cronologia di navigazione).
      browser: currentTabs.map((tab, index) => ({ tab, index })).filter(({ tab }) => tab.kind === 'browser' && !tab.hidden && !tab.isolated).map(({ tab, index }) => ({ id: tab.id, title: tab.title, url: browserControllers.current.get(tab.id)?.info().url || tab.initialUrl || '', index, ...(tab.pinned ? { pinned: true } : {}) })),
      activeBrowserId: currentTabs.some((tab) => tab.id === currentActive && tab.kind === 'browser') ? currentActive : null,
      // Schede del lettore testuale: il file, la posizione tra le schede e, se ci sono modifiche non salvate, il testo (bozza).
      texts: currentTabs.map((tab, index) => ({ tab, index })).filter(({ tab }) => tab.kind === 'text').map(({ tab, index }) => ({
        id: tab.id, path: tab.textPath, title: tab.title, index,
        ...(tab.dirty ? { draft: textBuffers.current.get(tab.id)?.getText?.() ?? tab.text, eol: tab.eol, bom: tab.bom, encoding: tab.encoding } : {}),
      })),
      activeTextId: currentTabs.some((tab) => tab.id === currentActive && tab.kind === 'text') ? currentActive : null,
      tabs: currentTabs.filter(isDocument).map((tab) => {
        const editor = currentEditors[tab.id]
        // Bozze e documenti mai salvati conservano il testo; gli altri si rileggono dal file.
        // Se l'editor non è ancora pronto (appena riaperta la sessione) il testo non salvato si tiene com'è: altrimenti un salvataggio troppo presto lo perderebbe.
        // Il Markdown si ricava solo quando serve (serializzare un documento grande a ogni salvataggio di sessione rallenta l'editor).
        const needsText = tab.dirty || !tab.sourcePath
        const unsavedText = !needsText ? undefined : editor ? editor.getMarkdown() : (tab.contentType === 'markdown' && typeof tab.content === 'string' && tab.content ? tab.content : undefined)
        const keepText = needsText && unsavedText !== undefined
        // Modifiche dell'assistente ancora da rivedere (o non ancora rimesse in sosta dopo la riapertura): restano nella sessione.
        const pending = (editor && serializePending(editor)) || tab.pending
        return {
          id: tab.id,
          filePath: tab.filePath,
          sourcePath: tab.sourcePath,
          title: tab.title,
          untitled: tab.untitled,
          dirty: tab.dirty,
          pinned: Boolean(tab.pinned),
          ...(tab.aiScore ? { aiScore: tab.aiScore } : {}),
          ...(pending ? { pending } : {}),
          closed: Boolean(tab.closed),
          ...(tab.readOnly && !tab.heldElsewhere ? { readOnly: true } : {}),
          ...(keepText ? { markdown: unsavedText } : {}),
          // La base della fusione (ciò che l'app sapeva del file) va con la bozza: senza, dopo un riavvio il primo salvataggio non potrebbe accorgersi che il file è cambiato nel frattempo.
          ...(keepText && typeof tab.synced === 'string' && tab.synced.length <= SYNCED_SESSION_MAX_CHARS ? { synced: tab.synced } : {}),
        }
      }),
    }
  }, [])

  const flushSession = useCallback(() => {
    clearTimeout(saveTimer.current)
    saveTimer.current = null
    if (!electronAPI || !latest.current.ready) return
    electronAPI.saveSession(buildSession()).catch((error) => console.error(error))
  }, [buildSession])

  const scheduleSave = useCallback(() => {
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(flushSession, SAVE_DELAY_MS)
  }, [flushSession])

  const applySession = useCallback(async (session) => {
    const restored = await restoreTabs(session)
    setTabs(restored)
    setActiveId(restored.some((tab) => tab.id === session?.activeBrowserId) ? session.activeBrowserId : restored.some((tab) => tab.id === session?.activeTextId) ? session.activeTextId : restored.some((tab) => tab.id === session?.activeId) ? session.activeId : restored.find(isDocument)?.id ?? restored[0].id)
    setSideTab(session && 'sideTab' in session ? session.sideTab : 'files')
    setExpandedPaths(new Set(session?.expanded || []))
    setAssistantOpen(Boolean(session?.assistantOpen))
    // Solo i documenti fissati (pin) tornano: quello allegato al prossimo messaggio vale una volta sola e non si ripropone da solo.
    setContextPins({ attachedId: null, pinnedIds: (session?.chatContext?.pinnedIds || []).filter((id) => restored.some((tab) => tab.id === id)) })
    // Le conversazioni ora stanno in .ow/chat: quella salvata nella sessione dalle versioni precedenti viene importata una volta.
    let activeConversation = session?.conversationId ?? null
    if (Array.isArray(session?.chat) && session.chat.length && (await electronAPI.getProject())) {
      try {
        const imported = await electronAPI.createConversation({ title: t('Imported conversation'), messages: session.chat })
        activeConversation = imported.id
      } catch (error) {
        console.warn('Importazione della conversazione non riuscita', error)
      }
    }
    setConversationId(activeConversation)
  }, [setSideTab])

  useEffect(() => {
    if (!electronAPI) return
    ;(async () => {
      const initial = await electronAPI.getProject()
      setProject(initial)
      setMainProject(await electronAPI.getMainProject())
      await applySession(await electronAPI.loadSession())
      // Senza progetto si parte dalla home dei progetti.
      if (!initial) setSideTab('projects')
      setReady(true)
    })()
  }, [applySession, setSideTab])

  // Qualsiasi cambio di stato persistente salva la sessione; le digitazioni passano da markDirty.
  useEffect(() => {
    if (ready) scheduleSave()
  }, [ready, tabs, activeId, sideTab, expandedPaths, assistantOpen, conversationId, contextPins, scheduleSave])

  useEffect(() => {
    const flushBeforeUnload = () => {
      if (!electronAPI || !latest.current.ready) return
      electronAPI.saveSessionSync(buildSession())
    }
    window.addEventListener('beforeunload', flushBeforeUnload)
    return () => window.removeEventListener('beforeunload', flushBeforeUnload)
  }, [buildSession])

  // Menu contestuale di editor e campi di testo (con i suggerimenti del correttore, che arrivano dal processo principale).
  useEffect(() => {
    if (!electronAPI) return undefined
    return electronAPI.onEditContextMenu((info) => {
      const items = []
      if (info.misspelledWord) {
        items.push(...info.suggestions.map((suggestion) => ({ label: suggestion, bold: true, onClick: () => electronAPI.replaceMisspelling(suggestion) })))
        if (!info.suggestions.length) items.push({ label: t('No suggestions'), disabled: true })
        items.push({ label: t('Add "{misspelledWord}" to dictionary', { misspelledWord: info.misspelledWord }), onClick: () => electronAPI.addToDictionary(info.misspelledWord) }, { separator: true })
      }
      if (info.isEditable) items.push({ label: t('Cut'), hint: `${modKey}X`, disabled: !info.flags.canCut, onClick: () => electronAPI.editAction('cut') })
      items.push({ label: t('Copy'), hint: `${modKey}C`, disabled: !info.flags.canCopy, onClick: () => electronAPI.editAction('copy') })
      if (info.isEditable) {
        items.push({ label: t('Paste'), hint: `${modKey}V`, disabled: !info.flags.canPaste, onClick: () => electronAPI.editAction('paste') }, { separator: true }, { label: t('Select all'), hint: `${modKey}A`, onClick: () => electronAPI.editAction('selectAll') })
      }
      // Clic destro su del testo selezionato nel documento: lo si può discutere con l'assistente, come dalla barra della selezione.
      const { editors: openEditors, tabs: openTabs, activeId: currentId } = latest.current
      const tab = openTabs.find((item) => item.id === currentId)
      const editor = openEditors[currentId]
      if (tab && editor && !editor.isDestroyed && editor.view.dom.contains(document.elementFromPoint(info.x, info.y))) {
        const text = selectedText(editor).trim()
        if (text) {
          const passage = { text, title: tab.title, filePath: tab.filePath || null }
          items.push(
            { separator: true },
            { label: t('Search the web'), onClick: () => searchInBrowser(text) },
            { label: t('Discuss with AI in a new chat'), onClick: () => discussPassage(passage, { newChat: true }) },
            { label: t('Discuss with AI in the current chat'), onClick: () => discussPassage(passage, { newChat: false }) },
          )
        }
      }
      setContextMenu({ x: info.x, y: info.y, items })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- si sottoscrive una volta sola: `discussPassage` è stabile e `searchInBrowser` usa solo `toolBridge` (creato una volta) e un setter di stato
  }, [])

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Un file trascinato fuori dall'explorer non deve far navigare la finestra verso il file.
  useEffect(() => {
    const block = (event) => { if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault() }
    window.addEventListener('dragover', block)
    window.addEventListener('drop', block)
    return () => { window.removeEventListener('dragover', block); window.removeEventListener('drop', block) }
  }, [])

  // Cambio progetto: la sessione del progetto corrente viene salvata prima, poi si carica quella del nuovo.
  // `adopt` (facoltativo): lavoro da fare nel nuovo progetto prima di mostrarlo (es. aprire documenti e riprendere una conversazione).
  const switchProject = useCallback(async (pick, adopt) => {
    flushSession()
    const chosen = await pick()
    if (!chosen || chosen === latest.current.project) return chosen
    setReady(false)
    setProject(chosen)
    await applySession(await electronAPI.loadSession())
    await adopt?.(chosen)
    setReady(true)
    return chosen
  }, [flushSession, applySession])

  // L'assistente ha creato un progetto: la conversazione lo segue (copiata nella sua chat), i documenti collegati si aprono nelle schede
  // (sono gli originali, non copie) e l'assistente riprende da dove era, ora con gli strumenti sui file.
  const moveToCreatedProject = useCallback(async ({ path: target, links, conversationId: movedId }) => {
    await electronAPI.copyConversationToProject({ id: movedId, target })
    await switchProject(() => electronAPI.openProject(target), async () => {
      const opened = []
      for (const file of links) {
        try { opened.push(createTab(await electronAPI.openDocumentPath(file))) } catch (error) { console.warn('Documento collegato non aperto', file, error) }
      }
      if (opened.length) {
        setTabs(opened)
        setActiveId(opened[0].id)
      }
      setConversationId(movedId)
      setAssistantOpen(true)
      setChatRequest({ id: Date.now(), resume: true, conversationId: movedId })
    })
  }, [switchProject])
  const moveToCreatedProjectRef = useRef(null)
  moveToCreatedProjectRef.current = moveToCreatedProject

  // Sposta un progetto in un'altra cartella (l'utente sceglie dove). Se è quello aperto, resta aperto nel nuovo posto: la sessione
  // si salva prima (con i vecchi percorsi), il processo principale la riscrive con i nuovi, e qui si ricarica.
  const moveProject = useCallback(async (directory) => {
    flushSession()
    const moved = await electronAPI.moveProject(directory)
    if (!moved) return null
    if (moved.wasOpen) {
      setReady(false)
      setProject(moved.path)
      await applySession(await electronAPI.loadSession())
      setReady(true)
    }
    return moved.path
  }, [flushSession, applySession])

  const chooseProject = useCallback(() => switchProject(() => electronAPI.chooseProject()), [switchProject])
  const openProject = useCallback((directory, options) => switchProject(() => electronAPI.openProject(directory, options)), [switchProject])
  openProjectRef.current = openProject
  // Scegliendo un progetto dal pannello Progetti si passa subito ai suoi file (se la scelta è annullata non cambia nulla).
  // Con la scheda Progetti attiva l'area centrale mostra la Home (la rete dei progetti) al posto dei documenti e della chat, che restano montati.
  const homeOpen = homeMode
  // Con la Home aperta il documento non si vede: il menu ne disattiva modifica, ricerca, salvataggio e stampa.
  useEffect(() => { electronAPI?.setHomeOpen?.(homeOpen) }, [homeOpen])
  // Dopo la prima visita la Home resta montata (nascosta quando non serve): ricerca, risultati e posizione nell'elenco restano com'erano al ritorno.
  const [homeSeen, setHomeSeen] = useState(false)
  useEffect(() => { if (homeOpen) setHomeSeen(true) }, [homeOpen])
  // Dalla Home: un progetto si apre (se non lo è già) e si passa ai suoi file; un risultato di ricerca apre anche il documento.
  const openFromHome = async (directory) => {
    if (project && samePath(directory, project)) { setSideTab('files'); return true }
    const chosen = await showFiles(openProject(directory))
    return Boolean(chosen)
  }
  const openHomeResult = async (hit) => {
    if (await openFromHome(hit.project)) openFileRef.current?.(hit.absolute)
  }
  const showFiles = (picking) => picking.then((chosen) => { if (chosen) setSideTab('files'); return chosen })

  // Nuova versione: controllo all'avvio (e a richiesta dalla finestra Informazioni), confronto con la versione in uso.
  const checkForUpdate = useCallback(async (silent = false) => {
    const version = await electronAPI.getAppVersion()
    setAppVersion(version)
    const release = await electronAPI.getLatestRelease(silent)
    const newer = release?.version && compareVersions(release.version, version) > 0
    // Una release già segnalata resta lo stesso oggetto: i controlli periodici non rimostrano l'avviso ogni volta.
    setUpdateRelease((previous) => (newer ? (previous?.version === release.version ? previous : release) : null))
    return Boolean(newer)
  }, [])

  // Controllo automatico secondo l'impostazione (Impostazioni → Informazioni): mai, all'avvio, o all'avvio e poi a intervalli.
  const [updateSchedule, setUpdateScheduleState] = useState(getUpdateSchedule)
  useEffect(() => subscribeUpdateSchedule(setUpdateScheduleState), [])
  useEffect(() => {
    if (!electronAPI) return undefined
    electronAPI.getAppVersion().then(setAppVersion).catch(() => {})
    if (updateSchedule === 'never') return undefined
    checkForUpdate(true).catch(() => {})
    const { interval } = scheduleOf(updateSchedule)
    if (!interval) return undefined
    const timer = setInterval(() => { checkForUpdate(true).catch(() => {}) }, interval)
    return () => clearInterval(timer)
  }, [checkForUpdate, updateSchedule])

  useEffect(() => {
    if (!updateRelease) return undefined
    setUpdateNoticeVisible(true)
    const timer = setTimeout(() => setUpdateNoticeVisible(false), 9000)
    return () => clearTimeout(timer)
  }, [updateRelease])

  useEffect(() => {
    if (!electronAPI) return undefined
    return electronAPI.onAppCommand((command) => {
      if (command === 'about' || command === 'check-updates') { setAboutCheck(command === 'check-updates'); setAboutOpen(true) }
      if (command === 'settings') openSettings()
      if (command === 'open-project') chooseProject()
      // Menu «Progetto»: le impostazioni si aprono qui; le azioni sull'albero dei file passano da lì (si mostra, se era chiuso).
      if (command === 'project-settings') setProjectSettingsOpen(true)
      else if (command === 'project-reveal') electronAPI.openProjectFolder().catch((reason) => setStatus(reason.message))
      else if (command.startsWith('project-')) { setSideTab('files'); setExplorerCommand({ name: command, id: Date.now() }) }
      if (command === 'view-endless' || command === 'view-pages') updateAppearance({ view: command.slice(5) })
      if (command === 'nav-back' || command === 'nav-forward') jumpsRef.current?.(command === 'nav-back' ? 'back' : 'forward')
    })
  }, [chooseProject, setSideTab])

  // Errori e avvisi del processo principale (anche quelli che finora si vedevano solo nel terminale) diventano notifiche.
  useEffect(() => {
    if (!electronAPI?.onAppNotice) return undefined
    return electronAPI.onAppNotice((notice) => notify(notice.level, notice.message, { detail: notice.detail }))
  }, [])

  // Indietro / Avanti nella cronologia dei salti: Alt+←/→ (Cmd+[ / ] su Mac) e i tasti laterali del mouse.
  useEffect(() => {
    const onKey = (event) => {
      const mac = navigator.platform.toLowerCase().includes('mac')
      const back = mac ? event.metaKey && event.key === '[' : event.altKey && !event.ctrlKey && event.key === 'ArrowLeft'
      const forward = mac ? event.metaKey && event.key === ']' : event.altKey && !event.ctrlKey && event.key === 'ArrowRight'
      if (!back && !forward) return
      event.preventDefault()
      jumpsRef.current?.(back ? 'back' : 'forward')
    }
    // Tasti laterali del mouse (3 = indietro, 4 = avanti): si ascoltano nella pagina, perché il comando di navigazione di Windows non arriva con tutti i mouse.
    // Si blocca anche la discesa del tasto, così il browser non tenta una sua navigazione.
    const onMouse = (event) => {
      if (event.button !== 3 && event.button !== 4) return
      event.preventDefault()
      if (event.type === 'mouseup') jumpsRef.current?.(event.button === 3 ? 'back' : 'forward')
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onMouse)
    window.addEventListener('mouseup', onMouse)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onMouse); window.removeEventListener('mouseup', onMouse) }
  }, [])

  // L'albero dei file si aggiorna quando la cartella del progetto cambia per mano di altri programmi (file incollati, creati, spostati, eliminati).
  useEffect(() => {
    if (!electronAPI || !project) return undefined
    electronAPI.watchWorkspace().catch(() => {})
    let busy = false
    let queued = null // { all, paths } richiesto mentre una rilettura è in corso
    // Un documento aperto e modificato da fuori si rilegge dal disco, se qui non ha modifiche non salvate né da rivedere; altrimenti si avvisa e si tiene la versione dell'editor.
    // Ciò che è successo a un documento cambiato fuori: resta scritto sulla scheda finché non lo si chiude o si salva (la riga di stato sparisce dopo pochi secondi).
    const notice = (id, kind, details = {}) => setTabs((list) => list.map((item) => (item.id === id ? { ...item, externalNotice: { kind, at: Date.now(), ...details } } : item)))
    const reloadChanged = async (paths) => {
      if (busy) {
        queued = { all: !paths || queued?.all, paths: [...(queued?.paths || []), ...(paths || [])] }
        return
      }
      busy = true
      try {
        const candidates = latest.current.tabs.filter((tab) => !tab.kind && tab.filePath && (!tab.readOnly || tab.heldElsewhere) && !tab.largeFile && !tab.closed && tab.contentType === 'markdown'
          && Date.now() - (ownSaveTimes.get(tab.id) || 0) > OWN_SAVE_QUIET_MS
          && (!paths || paths.some((changed) => samePath(changed, tab.filePath))))
        for (const candidate of candidates) {
         try {
          let document
          try {
            document = saveResult(await electronAPI.reopenDocument(candidate.filePath, {
              expectedContent: candidate.synced ?? candidate.content,
              heldElsewhere: candidate.heldElsewhere,
            }), reportBackupFailure)
          } catch { continue }
          if (document?.format !== 'markdown') continue
          const { tabs: currentTabs, editors: currentEditors } = latest.current
          const tab = currentTabs.find((item) => item.id === candidate.id)
          const editor = currentEditors[candidate.id]
          if (!tab || tab.closed || Date.now() - (ownSaveTimes.get(tab.id) || 0) <= OWN_SAVE_QUIET_MS) continue
          const live = editor && !editor.isDestroyed ? editor : null
          const current = live ? live.getMarkdown() : tab.content
          // Il file è com'era quando lo abbiamo letto (o coincide con l'editor): niente da rileggere. Il confronto con l'editor da solo non basta, perché il Markdown riscritto dall'editor può differire dal file anche senza modifiche.
          const sameAsDisk = (left, right) => String(left).trimEnd() === String(right).trimEnd()
          if (sameAsDisk(tab.content, document.content) || sameAsDisk(current, document.content)) continue
          if (tab.dirty || (live && getPending(live.state).length)) {
            // Con la base (il file com'era quando l'app lo ha letto o scritto) si fondono le due versioni per blocchi: ciò che è cambiato solo sul disco entra nell'editor
            // da rivedere (Accetta/Rifiuta), le modifiche dell'editor restano. Senza base (una bozza ripristinata) si tiene l'editor e si avvisa.
            const merge = live && typeof tab.synced === 'string' ? mergeExternalChange(live, tab.synced, document.content) : null
            const outcome = merge && !merge.identical ? applyExternalMerge(live, merge, trackEdit) : null
            if (merge && (merge.identical || outcome)) {
              setTabs((list) => list.map((item) => (item.id === tab.id ? { ...item, synced: document.content } : item)))
              if (outcome?.applied) {
                notice(tab.id, 'merged', { count: outcome.applied, conflicts: outcome.conflicts })
                setStatus(outcome.conflicts
                  ? t('"{title}" was changed outside OpenWriter. Changes merged, to review: {count} (in conflict with your edits: {conflicts}; your version is kept in the review)', { title: tab.title, count: outcome.applied, conflicts: outcome.conflicts })
                  : t('"{title}" was changed outside OpenWriter. Changes merged, to review: {count}', { title: tab.title, count: outcome.applied }))
              }
              continue
            }
            notice(tab.id, 'kept')
            setStatus(t('"{title}" was changed outside OpenWriter; your unsaved edits were kept. Saving keeps the outside version in the history', { title: tab.title }))
            continue
          }
          if (live) live.commands.setContent(document.content, { contentType: 'markdown', emitUpdate: false })
          setTabs((list) => list.map((item) => (item.id === tab.id && !item.dirty ? { ...item, content: document.content, synced: document.content } : item)))
         } catch (error) {
          // Un documento che non si riesce a rileggere non deve fermare gli altri né passare sotto silenzio.
          console.error('Rilettura di un documento cambiato fuori non riuscita', error)
          notice(candidate.id, 'failed', { error: String(error?.message || error) })
          setStatus(t('"{title}" was changed outside OpenWriter but could not be re-read: {error}', { title: candidate.title, error: String(error?.message || error) }))
         }
        }
      } finally {
        busy = false
        if (queued) { const next = queued; queued = null; reloadChanged(next.all ? null : next.paths) }
      }
    }
    // Un'altra finestra ha salvato un documento (anche fuori dal progetto, dove la cartella non si controlla): si rilegge come se fosse cambiato da fuori.
    const stopSaved = electronAPI.documents?.onSaved?.((event) => reloadChanged([event.path]))
    // Un documento spostato o rinominato, anche da un'altra finestra o da un agente: le schede che lo avevano seguono il file.
    const stopMoved = electronAPI.onPathMoved?.(({ from, to }) => {
      const affected = latest.current.tabs.some((tab) => [tab.sourcePath, tab.filePath, tab.textPath, tab.imagePath].some((value) => remapPath(value, from, to) !== value))
      if (affected) workspaceRef.current.pathRenamed(from, to)
    })
    const stopChanged = electronAPI.onWorkspaceChanged((paths) => {
      setExplorerRefresh((value) => value + 1)
      reloadChanged(Array.isArray(paths) ? paths : null)
    })
    return () => { stopChanged?.(); stopSaved?.(); stopMoved?.() }
  }, [project])

  // Un documento si modifica in una finestra alla volta (document-owners.cjs): a ogni cambio delle schede si dice al nucleo quali documenti questa finestra vuole tenere.
  // Quelli che un'altra sta già modificando diventano di sola lettura (e si aggiornano ai salvataggi); appena si liberano si riprova. Una scheda che torna libera
  // riprende a essere modificabile.
  const wantedDocuments = tabs
    .filter((tab) => !tab.kind && tab.filePath && !tab.closed && !tab.largeFile && tab.contentType === 'markdown' && (!tab.readOnly || tab.heldElsewhere))
    .map((tab) => tab.filePath)
    .sort()
  const wantedKey = JSON.stringify(wantedDocuments)
  const claimDocuments = useCallback(() => {
    const documents = electronAPI?.documents
    if (!documents) return
    const wanted = JSON.parse(wantedKey)
    documents.setHeld(wanted).then(({ refused }) => {
      const refusedKeys = new Set((refused || []).map((item) => item.toLowerCase()))
      setTabs((list) => {
        let changed = false
        const next = list.map((tab) => {
          if (tab.kind || !tab.filePath || !wanted.includes(tab.filePath)) return tab
          const taken = refusedKeys.has(tab.filePath.toLowerCase())
          if (taken && !tab.heldElsewhere) { changed = true; return { ...tab, readOnly: true, heldElsewhere: true } }
          if (!taken && tab.heldElsewhere) { changed = true; const { heldElsewhere: _held, readOnly: _readOnly, ...rest } = tab; return rest }
          return tab
        })
        return changed ? next : list
      })
    }).catch(() => { /* senza il nucleo ogni finestra modifica come prima */ })
  }, [wantedKey])
  useEffect(() => { claimDocuments() }, [claimDocuments])
  useEffect(() => {
    const documents = electronAPI?.documents
    if (!documents) return undefined
    const stopReleased = documents.onReleased?.(() => claimDocuments())
    // Un'altra finestra chiede di vedere un documento che modifichiamo noi: si mostra la sua scheda.
    const stopReveal = documents.onReveal?.(({ path: revealed }) => {
      const tab = latest.current.tabs.find((item) => !item.kind && item.filePath && samePath(item.filePath, revealed))
      if (tab) setActiveId(tab.id)
    })
    return () => { stopReleased?.(); stopReveal?.() }
  }, [claimDocuments])

  // Note e segnalibri scritti da fuori (l'agente, tramite il server MCP) compaiono subito, senza riaprire il documento.
  useEffect(() => {
    if (!electronAPI?.onAnnotationsChanged || !project) return undefined
    return electronAPI.onAnnotationsChanged(() => { setNotesVersion((value) => value + 1); setBookmarksVersion((value) => value + 1); setMemoryVersion((value) => value + 1) })
  }, [project])

  // Le proposte di memoria in attesa: il numero sull'icona della Memoria.
  useEffect(() => {
    if (!electronAPI || !project) { setMemoryPending(0); return }
    electronAPI.listMemory().then((entries) => setMemoryPending(entries.filter((entry) => entry.status === 'proposed').length)).catch(() => setMemoryPending(0))
  }, [project, memoryVersion])

  // Con i dati del progetto fuori dalla sua cartella, i file di istruzioni (`.ow/context.md`…) stanno lì.
  useEffect(() => {
    if (!electronAPI) return
    electronAPI.getProjectSettings().then((settings) => setDataDirectory(settings.external ? settings.path : '')).catch(() => setDataDirectory(''))
  }, [project, settingsVersion])

  // Carattere dell'editor specifico del progetto aperto, se le sue impostazioni ne indicano uno.
  useEffect(() => {
    if (!electronAPI) return
    electronAPI.getProjectSettings().then((settings) => setProjectEditor(settings.available ? settings.editor : null)).catch(() => setProjectEditor(null))
  }, [project])

  const registerEditor = useCallback((id, editor) => {
    setEditors((current) => {
      if (!editor) {
        const { [id]: _removed, ...rest } = current
        return rest
      }
      return { ...current, [id]: editor }
    })
  }, [])

  const toggleExpanded = useCallback((directory) => {
    setExpandedPaths((current) => {
      const next = new Set(current)
      if (!next.delete(directory)) next.add(directory)
      return next
    })
  }, [])

  const dialogs = useDialogs()
  const dialogsRef = useRef(dialogs)
  dialogsRef.current = dialogs

  const workspace = useMemo(() => ({
    newTab() {
      const tab = createTab()
      setTabs((current) => [...current, tab])
      setActiveId(tab.id)
    },
    // `preview`: aperto con un clic dall'elenco dei file, come anteprima: il prossimo file aperto così prende il suo posto, finché non ci si lavora
    // (modifica, scorrimento, clic nel testo, doppio clic, fissare la scheda). `permanent`: se è già un'anteprima, la rende una scheda a tutti gli effetti.
    openDocument(document, { preview = false, permanent = false } = {}) {
      const existing = latest.current.tabs.find((tab) => tab.sourcePath === document.filePath)
      if (existing?.closed) {
        // Scheda fissata chiusa: si ricarica il documento al suo posto.
        setTabs((current) => current.map((tab) => (tab.id === existing.id ? { ...createTab(document, existing.id), pinned: true } : tab)))
        setActiveId(existing.id)
        return
      }
      if (existing) {
        if (permanent && existing.preview) setTabs((current) => current.map((tab) => (tab.id === existing.id ? { ...tab, preview: false } : tab)))
        setActiveId(existing.id)
        return
      }
      const tab = { ...createTab(document), ...(preview && !permanent ? { preview: true } : {}) }
      setTabs((current) => {
        if (tab.preview) {
          // L'anteprima precedente (mai toccata, non fissata) si chiude: la nuova prende il suo posto.
          const index = current.findIndex((item) => item.kind !== 'browser' && item.preview && !item.dirty && !item.pinned && !item.closed)
          if (index !== -1) return current.map((item, position) => (position === index ? tab : item))
        }
        return [...current, tab]
      })
      setActiveId(tab.id)
      setStatus(t('Opened'))
    },
    // Pulsante "Apri" di una scheda fissata chiusa: rilegge il documento dal file.
    // Apre per intero un file grande (da anteprima): l'editor può impiegare molto e l'app non risponde nel frattempo, quindi prima si mostra un avviso
    // di caricamento (l'animazione gira anche con il thread dell'interfaccia occupato) e solo dopo si costruisce il documento.
    async openFull(id) {
      const tab = latest.current.tabs.find((item) => item.id === id)
      if (!tab?.largeFile || !tab.sourcePath) return
      setLargeLoading(t('Opening “{title}” ({size} MB)… the application may not respond for a while.', { title: tab.title, size: (tab.largeFile.chars / 1048576).toFixed(1) }))
      await sleep(80)
      try {
        let document
        try { document = await electronAPI.openDocumentPath(tab.sourcePath) } catch { document = await electronAPI.reopenDocument(tab.sourcePath) }
        setTabs((current) => current.map((item) => (item.id === id ? { ...createTab({ ...document, full: true }, id), pinned: item.pinned } : item)))
      } catch (error) {
        console.error(error)
        setStatus(t('Could not open the file'))
      } finally {
        setTimeout(() => setLargeLoading(null), 0)
      }
    },
    // Apre un documento già letto: se è grande, costruire l'editor blocca l'interfaccia per un po', quindi prima si mostra il riquadro di attesa e si lascia
    // dipingere (due fotogrammi) prima di cominciare; il riquadro sparisce quando l'editor è montato.
    async openLoaded(document, options) {
      // Un file scelto con "Apri…" che non è un documento arriva già letto per il lettore testuale.
      if (document?.format === 'text') { workspaceRef.current.openTextFile(document, options); return }
      const heavy = String(document?.content ?? '').length > HEAVY_DOCUMENT_CHARS
      if (heavy) {
        setLargeLoading(t('Opening “{name}”…', { name: document.title || baseName(document.filePath || document.sourcePath || '') }))
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      }
      try { workspaceRef.current.openDocument(document, options) } finally { if (heavy) setTimeout(() => setLargeLoading(null), 0) }
    },
    // Estrae le immagini incorporate di un file Markdown in file collegati (anche molto grande: si lavora sul disco, senza editor) e apre il risultato.
    async extractImages(source = null, near = null) {
      // Il main avvisa quando, scelti i file, parte la conversione vera (prima ci sono solo le finestre di scelta).
      const stop = electronAPI.onExtractMarkdownImagesStart?.((info) => setLargeLoading(t('Extracting the images of “{name}” ({size} MB)…', info)))
      try {
        const result = await electronAPI.extractMarkdownImages({ source, directory: near ? near.replace(/[\\/][^\\/]*$/, '') : undefined })
        if (!result) return
        if (!result.path) { setStatus(t('No embedded images found in this file')); notify('info', t('No embedded images found in this file')); return }
        setStatus(t('{count} images extracted into the “images” folder', { count: result.count }))
        notify('success', t('{count} images extracted into the “images” folder', { count: result.count }))
        await workspaceRef.current.openLoaded(await electronAPI.openDocumentPath(result.path))
      } catch (error) {
        console.error(error)
        setStatus(t('The operation failed'))
      } finally {
        stop?.()
        setLargeLoading(null)
      }
    },
    async reopenTab(id) {
      const tab = latest.current.tabs.find((item) => item.id === id)
      if (!tab?.closed) return
      try {
        const document = await electronAPI.reopenDocument(tab.sourcePath)
        setTabs((current) => current.map((item) => (item.id === id ? { ...createTab(document, id), pinned: true } : item)))
        setActiveId(id)
      } catch (error) {
        console.error(error)
        setStatus(t('Could not open the file'))
      }
    },
    // Salvataggio chiesto dall'utente: con modifiche dell'assistente ancora da rivedere chiede conferma e le accetta tutte, altrimenti resterebbero
    // segnate "da rivedere" in un file già salvato. Annullando non si salva e non si accetta nulla. Si accetta solo dopo aver scritto il file: il testo scritto
    // è quello dell'editor, con le modifiche già dentro, e se il salvataggio si annulla («Salva con nome»), fallisce o si ferma per un conflitto la revisione resta com'era.
    async saveWithReview(id, options) {
      const editor = latest.current.editors[id]
      const review = Boolean(editor && !editor.isDestroyed && getPending(editor.state).length)
      if (review && !(await dialogsRef.current.confirm(t('This document has edits by the assistant still to review: saving accepts them all. Save and accept them?'), { confirmLabel: t('Save and accept all') }))) return false
      const saved = await workspaceRef.current.saveTab(id, options)
      if (saved && review) {
        const live = latest.current.editors[id]
        if (live && !live.isDestroyed) acceptAll(live)
      }
      return saved
    },
    // Scrive il Markdown di una scheda nel suo file → { path, content }, o null se non si è scritto nulla (annullato, errore, o il file è cambiato sul disco).
    // Il processo principale confronta il file con la base (`synced`, ciò che l'app ha letto o scritto per ultimo) e, se un altro programma lo ha cambiato, non scrive:
    // la versione del disco si fonde con l'editor come per ogni modifica esterna, e a salvare si riprova dopo averla rivista.
    async writeMarkdown(tab, markdown, saveAs) {
      const request = async (expectedContent) => saveResult(await electronAPI.saveMarkdown({
        filePath: tab.filePath, markdown, saveAs, returnContent: true,
        ...(typeof expectedContent === 'string' && !saveAs ? { expectedContent } : {}),
      }), reportBackupFailure)
      let saved = await request(tab.synced)
      if (saved?.conflict) {
        if (await workspaceRef.current.resolveSaveConflict(tab.id, saved.content) !== 'retry') return null
        saved = await request(saved.content)
        if (saved?.conflict) { setStatus(t('"{title}" was changed outside OpenWriter: it was not saved, to avoid overwriting the outside changes', { title: tab.title })); return null }
      }
      return saved
    },
    // Il file è cambiato sul disco dopo l'ultima lettura e il salvataggio si è fermato prima di scrivere: si fonde la versione del disco con l'editor.
    // → 'retry' se non c'è nulla da rivedere (il disco cambia solo ciò che l'editor ha già, o solo nella forma): si può salvare; 'stop' altrimenti.
    async resolveSaveConflict(id, diskContent) {
      const { tabs: currentTabs, editors: currentEditors } = latest.current
      const tab = currentTabs.find((item) => item.id === id)
      const live = currentEditors[id]
      const merge = tab && live && !live.isDestroyed && typeof tab.synced === 'string' ? mergeExternalChange(live, tab.synced, diskContent) : null
      const outcome = merge ? (merge.identical ? { applied: 0, conflicts: 0 } : applyExternalMerge(live, merge, trackEdit)) : null
      if (!outcome) {
        setStatus(t('"{title}" was changed outside OpenWriter: it was not saved, to avoid overwriting the outside changes', { title: tab?.title || '' }))
        return 'stop'
      }
      setTabs((list) => list.map((item) => (item.id === id ? { ...item, synced: diskContent } : item)))
      if (!outcome.applied) return 'retry'
      setStatus(t('"{title}" was changed outside OpenWriter while saving. Changes merged, to review: {count}. Review them and save again', { title: tab.title, count: outcome.applied }))
      return 'stop'
    },
    // Salva una scheda: se ha già un file lo sovrascrive, altrimenti (o con "salva con nome") chiede dove. Restituisce true se salvata.
    async saveTab(id, { saveAs = false } = {}) {
      const { tabs: currentTabs, editors: currentEditors } = latest.current
      const tab = currentTabs.find((item) => item.id === id)
      const editor = currentEditors[id]
      if (!tab || !editor) return false
      try {
        const markdown = editor.getMarkdown()
        const savedDoc = editor.state.doc
        const saved = await workspaceRef.current.writeMarkdown(tab, markdown, saveAs)
        if (!saved) return false
        workspaceRef.current.markSaved(id, saved.path, { changed: changedDuring(latest, id, markdown, savedDoc), synced: saved.content })
        return true
      } catch (error) {
        console.error(error)
        setStatus(t('The operation failed'))
        return false
      }
    },
    async closeTab(id) {
      const tab = latest.current.tabs.find((item) => item.id === id)
      if (!tab) return
      // Con modifiche non salvate si propone di salvare prima di chiudere (annullando il salvataggio la scheda resta aperta).
      if (tab.dirty) {
        const choice = await dialogsRef.current.choose(t('Save the changes to “{title}” before closing?', { title: tab.title }), [
          { value: 'save', label: t('Save'), primary: true },
          { value: 'discard', label: t('Don\'t save'), danger: true },
          { value: 'cancel', label: t('Cancel') },
        ])
        if (!choice || choice === 'cancel') return
        if (choice === 'save' && !(await (tab.kind === 'text' ? workspaceRef.current.saveText(id) : workspaceRef.current.saveWithReview(id)))) return
      }
      // Una scheda fissata con un file non sparisce: resta al suo posto senza documento, con il pulsante "Apri".
      if (tab.pinned && tab.sourcePath && !tab.closed) {
        setTabs((list) => list.map((item) => (item.id === id ? { ...item, closed: true, dirty: false, content: '' } : item)))
        return
      }
      const current = latest.current.tabs
      const remaining = current.filter((item) => item.id !== id)
      // Si può chiudere anche l'ultima scheda: l'editor resta senza documenti, con i pulsanti per crearne o aprirne uno.
      setTabs(remaining)
      setActiveId((active) => {
        if (active !== id) return active
        const index = current.findIndex((item) => item.id === id)
        return (remaining[index] || remaining[remaining.length - 1])?.id ?? null
      })
    },
    pathRenamed(from, to) {
      setTabs((current) => current.map((tab) => {
        if (tab.kind === 'image') {
          const imagePath = remapPath(tab.imagePath, from, to)
          return imagePath === tab.imagePath ? tab : { ...tab, imagePath, title: baseName(imagePath) }
        }
        if (tab.kind === 'text') {
          const textPath = remapPath(tab.textPath, from, to)
          return textPath === tab.textPath ? tab : { ...tab, textPath, title: baseName(textPath) }
        }
        const sourcePath = remapPath(tab.sourcePath, from, to)
        const filePath = remapPath(tab.filePath, from, to)
        if (sourcePath === tab.sourcePath && filePath === tab.filePath) return tab
        const title = tab.sourcePath && tab.title === baseName(tab.sourcePath) ? baseName(sourcePath) : tab.title
        return { ...tab, sourcePath, filePath, title }
      }))
      setExpandedPaths((current) => new Set([...current].map((item) => remapPath(item, from, to))))
      setHistoryVersion((value) => value + 1)
      setStatus(t('Renamed'))
    },
    // Le schede di un file eliminato si chiudono, anche se avevano modifiche.
    pathDeleted(target) {
      setTabs((current) => {
        const remaining = current.filter((tab) => !isInside(tab.kind === 'image' ? tab.imagePath : tab.kind === 'text' ? tab.textPath : tab.sourcePath || tab.filePath, target))
        return remaining.some(isDocument) ? remaining : [...remaining, createTab()]
      })
      setExpandedPaths((current) => new Set([...current].filter((item) => !isInside(item, target))))
      setHistoryVersion((value) => value + 1)
      setStatus(t('Moved to the trash'))
    },
    // Fissa o stacca una scheda; le fissate stanno sempre a sinistra.
    togglePin(id) {
      // Staccare una scheda fissata già chiusa la elimina (non ha documento da tenere aperto).
      if (latest.current.tabs.find((tab) => tab.id === id)?.closed) { setTabs((current) => current.filter((tab) => tab.id !== id)); return }
      setTabs((current) => keepPinnedFirst(current.map((tab) => (tab.id === id ? { ...tab, pinned: !tab.pinned, preview: false } : tab))))
    },
    // Trascinamento: la scheda `id` passa davanti a `beforeId` (restando nel proprio gruppo, fissate o no).
    moveTab(id, beforeId) {
      if (id === beforeId) return
      setTabs((current) => {
        const moving = current.find((tab) => tab.id === id)
        if (!moving) return current
        const rest = current.filter((tab) => tab.id !== id)
        const position = rest.findIndex((tab) => tab.id === beforeId)
        if (position === -1) return current
        return keepPinnedFirst([...rest.slice(0, position), moving, ...rest.slice(position)])
      })
    },
    requestFind(replace) {
      setFindRequest((current) => ({ nonce: current.nonce + 1, replace }))
    },
    // Con un indirizzo (da «Riferimenti web») la scheda si apre su quella pagina; il pulsante «nuovo browser» chiama senza (e passa l'evento: non è un indirizzo).
    // `background`: la scheda si apre senza passarci sopra (come il clic centrale su un link); `afterId`: accanto alla scheda da cui parte, non in fondo.
    openBrowser(url, { background = false, afterId = null, isolated = false } = {}) {
      const tab = { ...createBrowserTab(typeof url === 'string' ? url : undefined), ...(isolated ? { isolated: true } : {}) }
      if (!background) lastBrowserId.current = tab.id
      setTabs((current) => {
        const index = afterId ? current.findIndex((item) => item.id === afterId) : -1
        return index === -1 ? [...current, tab] : keepPinnedFirst([...current.slice(0, index + 1), tab, ...current.slice(index + 1)])
      })
      if (!background) setActiveId(tab.id)
    },
    setTitle(id, title) {
      setTabs((current) => current.map((tab) => (tab.id === id && title ? { ...tab, title } : tab)))
    },
    // Il testo è tornato uguale a quello salvato (per esempio dopo "Annulla"): la scheda non è più modificata.
    dismissExternalNotice(id) {
      setTabs((current) => current.map((tab) => (tab.id === id && tab.externalNotice ? { ...tab, externalNotice: undefined } : tab)))
    },
    markClean(id) {
      setTabs((current) => (current.some((tab) => tab.id === id && tab.dirty) ? current.map((tab) => (tab.id === id ? { ...tab, dirty: false } : tab)) : current))
      scheduleSave()
    },
    // L'utente (o l'assistente) ha lavorato sul documento: l'anteprima diventa una scheda a tutti gli effetti.
    // Controllo "quanto sembra scritto da un'AI": si chiede all'assistente, che registra il punteggio con lo strumento set_ai_score.
    requestAiCheck(id) {
      setActiveId(id)
      setAssistantOpen(true)
      // `hidden`: la chat mostra una pillola come per gli strumenti al posto del testo della richiesta, che il modello riceve comunque.
      const tab = latest.current.tabs.find((item) => item.id === id)
      setChatRequest({ id: Date.now(), ...aiCheckRequest('', tab ? { id, title: tab.title, path: tab.filePath || tab.sourcePath } : null) })
    },
    // Nella scheda di un'immagine si passa a un'altra immagine (frecce, pulsanti ai lati): la scheda resta la stessa.
    changeImage(id, imagePath) {
      setTabs((current) => current.map((tab) => (tab.id === id && tab.kind === 'image' ? { ...tab, imagePath, title: baseName(imagePath) } : tab)))
    },
    // Apre un file di testo (che non è un documento) nel lettore testuale, leggendolo dal disco; `preview` e `permanent` come per i documenti.
    async openText(filePath, options = {}) {
      const existing = latest.current.tabs.find((tab) => tab.kind === 'text' && samePath(tab.textPath, filePath))
      if (!existing) {
        try {
          workspaceRef.current.openTextFile(await electronAPI.openTextFile(filePath), options)
        } catch (error) {
          console.error(error)
          setStatus(t('Could not open the file'))
          notify('error', String(error.message || '').replace(/^Error invoking remote method '[^']*': (Error: )?/, '') || t('Could not open the file'))
        }
        return
      }
      workspaceRef.current.openTextFile({ filePath }, options)
    },
    // Apre nel lettore testuale un file già letto (`file`: { filePath, content, eol, bom }): se è già aperto torna a quella scheda.
    openTextFile(file, { preview = false, permanent = false } = {}) {
      const existing = latest.current.tabs.find((tab) => tab.kind === 'text' && samePath(tab.textPath, file.filePath))
      if (existing) {
        if (permanent && existing.preview) setTabs((current) => current.map((tab) => (tab.id === existing.id ? { ...tab, preview: false } : tab)))
        setActiveId(existing.id)
        return
      }
      const tab = { ...createTextTab(file), ...(preview && !permanent ? { preview: true } : {}) }
      setTabs((current) => {
        if (tab.preview) {
          const index = current.findIndex((item) => item.kind !== 'browser' && item.preview && !item.dirty && !item.pinned && !item.closed)
          if (index !== -1) return current.map((item, position) => (position === index ? tab : item))
        }
        return [...current, tab]
      })
      setActiveId(tab.id)
    },
    // Salva una scheda del lettore testuale nel suo file (o, con "salva con nome", dove si sceglie): il testo, con i suoi a capo e la sua firma, com'è nel campo.
    // Il formato con cui si salverà il file di testo: `eol` ('lf' o 'crlf') e `bom` (la firma UTF-8). Si sceglie dalla barra di stato.
    setTextFormat(id, { eol, bom, encoding } = {}) {
      setTabs((current) => current.map((item) => (item.id === id && item.kind === 'text'
        ? { ...item, ...(eol === 'lf' || eol === 'crlf' ? { eol } : {}), ...(typeof bom === 'boolean' ? { bom } : {}), ...(encoding ? { encoding } : {}) }
        : item)))
      scheduleSave()
    },
    async saveText(id, { saveAs = false } = {}) {
      const tab = latest.current.tabs.find((item) => item.id === id)
      const buffer = textBuffers.current.get(id)
      if (!tab || tab.kind !== 'text' || !buffer) return false
      const text = buffer.getText()
      try {
        const savedPath = saveResult(await electronAPI.saveTextFile({ filePath: tab.textPath, text, eol: tab.eol, bom: tab.bom, encoding: tab.encoding, saveAs, expectedText: typeof tab.savedText === 'string' && !saveAs ? tab.savedText : undefined }), reportBackupFailure)
        if (!savedPath) return false
        buffer.markSaved(text)
        setTabs((current) => current.map((item) => (item.id === id ? { ...item, textPath: savedPath, title: baseName(savedPath), dirty: false, savedText: text, preview: false, savedEol: tab.eol, savedBom: tab.bom, savedEncoding: tab.encoding } : item)))
        setExplorerRefresh((value) => value + 1)
        scheduleSave()
        return true
      } catch (error) {
        console.error(error)
        setStatus(t('The operation failed'))
        notify('error', String(error.message || '').replace(/^Error invoking remote method '[^']*': (Error: )?/, '') || t('The operation failed'))
        return false
      }
    },
    // Apre un'immagine del progetto in una scheda di visualizzazione (sola lettura); `preview` e `permanent` come per i documenti.
    openImage(imagePath, { preview = false, permanent = false } = {}) {
      const existing = latest.current.tabs.find((tab) => tab.kind === 'image' && samePath(tab.imagePath, imagePath))
      if (existing) {
        if (permanent && existing.preview) setTabs((current) => current.map((tab) => (tab.id === existing.id ? { ...tab, preview: false } : tab)))
        setActiveId(existing.id)
        return
      }
      const tab = { ...createImageTab(imagePath), ...(preview && !permanent ? { preview: true } : {}) }
      setTabs((current) => {
        if (tab.preview) {
          const index = current.findIndex((item) => item.kind !== 'browser' && item.preview && !item.dirty && !item.pinned && !item.closed)
          if (index !== -1) return current.map((item, position) => (position === index ? tab : item))
        }
        return [...current, tab]
      })
      setActiveId(tab.id)
    },
    // I dati delle modifiche in sosta salvati nella sessione sono stati rimessi nell'editor: da qui in poi vale lo stato dell'editor.
    clearPendingData(id) {
      setTabs((current) => (current.some((tab) => tab.id === id && tab.pending) ? current.map((tab) => { if (tab.id !== id) return tab; const { pending, ...rest } = tab; return rest }) : current))
    },
    // Una modifica è stata accettata o rifiutata: si aggiorna la sessione.
    pendingChanged() { setPendingTick((value) => value + 1); scheduleSave() },
    promoteTab(id) {
      setTabs((current) => (current.some((tab) => tab.id === id && tab.preview) ? current.map((tab) => (tab.id === id ? { ...tab, preview: false } : tab)) : current))
    },
    markDirty(id) {
      setTabs((current) => (current.some((tab) => tab.id === id && !tab.dirty) ? current.map((tab) => (tab.id === id ? { ...tab, dirty: true, preview: false, ...(tab.aiScore ? { aiScore: { ...tab.aiScore, stale: true } } : {}) } : tab)) : current))
      scheduleSave()
    },
    // `changed` (da `changedDuring`): mentre si scriveva il testo è cambiato, quindi la scheda resta modificata; `savedDoc` è il testo che ora sta nel file.
    // `synced`: il contenuto del file com'è stato scritto: la base per fondere una modifica esterna (vedi `synced` in createTab).
    markSaved(id, filePath, { changed, synced } = {}) {
      ownSaveTimes.set(id, Date.now())
      setTabs((current) => current.map((tab) => (tab.id === id ? { ...tab, externalNotice: undefined, filePath, sourcePath: filePath, title: baseName(filePath), dirty: Boolean(changed), savedDoc: changed ? changed.savedDoc : undefined, ...(typeof synced === 'string' ? { synced } : {}), convertTo: undefined } : tab)))
      setExplorerRefresh((value) => value + 1)
      setHistoryVersion((value) => value + 1)
    },
  }), [scheduleSave])

  const getEditor = useCallback((id) => editors[id], [editors])

  // Stampa, esportazioni ed estrazione delle immagini chieste dal file manager per un file, aperto o no.
  // Aperto in una scheda vale il testo dell'editor, modifiche non salvate comprese (non l'anteprima troncata di un file grande); se no, il file su disco.
  async function runFileCommand(command, filePath) {
    if (command === 'extract-markdown-images') return workspace.extractImages(filePath, filePath)
    let detached = null
    try {
      const tab = tabs.find((item) => item.filePath === filePath && !item.largeFile && editors[item.id])
      if (!tab) detached = detachedEditor(await electronAPI.openDocumentPath(filePath), filePath)
      await runExportCommand(command, tab ? editors[tab.id] : detached, { documentPath: filePath, name: baseName(filePath) }, setStatus)
    } catch (error) {
      console.error(error)
      setStatus(t('The operation failed'))
    } finally {
      detached?.destroy()
    }
  }

  // Ctrl+F / Ctrl+H anche quando il menu nativo non intercetta il tasto.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      const key = event.key.toLowerCase()
      if (key !== 'f' && key !== 'h') return
      event.preventDefault()
      workspace.requestFind(key === 'h')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [workspace])

  const registerBrowser = useCallback((id, controller) => {
    if (controller) browserControllers.current.set(id, controller)
    else browserControllers.current.delete(id)
  }, [])

  // Ponte per gli strumenti dell'assistente: legge sempre lo stato più recente tramite `latest`.
  const toolBridge = useMemo(() => {
    const toolBridge = {
    getDocument(relativePath) {
      const { tabs: currentTabs, editors: currentEditors, project: currentProject, contextTabId, dataDirectory: currentData } = latest.current
      const documents = currentTabs.filter(isLive)
      const given = relativePath ? instructionPath(String(relativePath).replace(/\\/g, '/'), currentProject, currentData) : null
      const wanted = given ? (isAbsolutePath(given) ? given : `${currentProject}/${given}`) : null
      const tab = wanted
        ? documents.find((item) => samePath(item.filePath, wanted) || samePath(item.sourcePath, wanted))
        : documents.find((item) => item.id === contextTabId)
      if (!tab) throw new Error(wanted ? t('The document "{relativePath}" is not open in a tab: ask the user to open it', { relativePath }) : t('No document open'))
      if (!currentEditors[tab.id]) throw new Error(t('The document editor is not ready yet'))
      return { tab, editor: currentEditors[tab.id] }
    },
    // Testo attuale dell'editor per un file del progetto aperto in una scheda (anche con modifiche non salvate).
    getOpenDocumentText(relativePath) {
      const { tabs: currentTabs, editors: currentEditors, project: currentProject } = latest.current
      const given = String(relativePath).replace(/\\/g, '/')
      if (!currentProject && !isAbsolutePath(given)) return null
      const wanted = isAbsolutePath(given) ? given : `${currentProject}/${given}`
      const tab = currentTabs.filter(isLive).find((item) => samePath(item.filePath, wanted) || samePath(item.sourcePath, wanted))
      // L'anteprima di un file grande contiene solo l'inizio: l'assistente legge il file da disco.
      if (tab?.largeFile) return null
      const editor = tab && currentEditors[tab.id]
      return editor ? { text: editor.getMarkdown(), dirty: tab.dirty } : null
    },
    // Documenti aperti con modifiche non salvate, col testo dell'editor: la ricerca li usa al posto del file su disco, che è più vecchio.
    getDirtyDocuments() {
      const { tabs: currentTabs, editors: currentEditors } = latest.current
      return currentTabs.filter((tab) => isLive(tab) && tab.dirty && tab.filePath && currentEditors[tab.id]).map((tab) => ({ path: tab.filePath, text: currentEditors[tab.id].getMarkdown() }))
    },
    // Imagine che l'utente ha aperta nella scheda attiva (percorso relativo al progetto), se la scheda attiva è un'immagine.
    activeImagePath() {
      const { tabs: currentTabs, project: currentProject, activeId: currentActive } = latest.current
      const tab = currentTabs.find((item) => item.id === currentActive && item.kind === 'image')
      return tab ? relativeToProject(currentProject, tab.imagePath) : null
    },
    activeDocumentPath() {
      const { tabs: currentTabs, project: currentProject, contextTabId } = latest.current
      const tab = currentTabs.find((item) => item.id === contextTabId)
      return tab?.filePath ? relativeToProject(currentProject, tab.filePath) || tab.filePath.replace(/\\/g, '/') : null
    },
    // Schede del browser, con indirizzo e titolo attuali (anche se l'utente ha navigato per conto suo).
    async listBrowserTabs() {
      const { tabs: currentTabs, activeId: current } = latest.current
      return currentTabs.filter((tab) => tab.kind === 'browser' && tab.id !== mcpBrowser.current.id).map((tab, index) => ({
        number: index + 1,
        id: tab.id.slice(0, 6),
        active: tab.id === current,
        own: agentBrowsers.current.ids.has(tab.id),
        ...(browserControllers.current.get(tab.id)?.info() || { url: '', title: tab.title }),
      }))
    },
    // Sceglie la scheda su cui lavorare. `agent` (le chiamate dell'assistente): la navigazione (`navigate`, o `newTab`) avviene sempre in una sua scheda di lavoro,
    // riusata o aperta una volta e chiusa a fine risposta, mai in una scheda dell'utente, nemmeno se la indica; la lettura può riguardare qualsiasi scheda (indicata,
    // altrimenti la sua, altrimenti quella in primo piano, l'ultima usata o la prima). Senza `agent` (l'utente) si usa la scheda in primo piano o l'ultima, o una nuova con `newTab`.
    // `create` ne apre una nuova se non ce n'è; `activate` la porta in primo piano. Il risultato dice se la scheda è dell'assistente (`own`) e se quella indicata è stata lasciata stare (`skippedUserTab`).
    // `mcp`: la scheda di lavoro degli agenti MCP (vedi mcpBrowserTarget); le altre opzioni non contano.
    // Le schede nuove dell'agente nascono nella sessione isolata se l'Isolamento web è acceso (vedi webIsolation.js); per navigare si riusa solo una scheda
    // dell'agente nata con lo stesso isolamento.
    // `userTab`: la scheda web che l'utente ha in primo piano (per un agente MCP che chiede di guardarla, vedi mcpRequests.js); nessun'altra.
    async getBrowser({ tab: reference, newTab = false, create = true, activate = true, agent = false, navigate = false, hidden = false, mcp = false, userTab = false } = {}) {
      if (mcp) return toolBridge.mcpBrowserTarget({ create, navigate })
      if (userTab) return toolBridge.userBrowserTarget()
      const list = latest.current.tabs.filter((item) => item.kind === 'browser' && item.id !== mcpBrowser.current.id)
      const isOwn = (item) => agentBrowsers.current.ids.has(item.id)
      const isolated = agent ? await webIsolationNow(electronAPI) : false
      const sameSession = (item) => Boolean(item.isolated) === isolated
      // `matching`: per navigare, solo una scheda dell'agente nella sessione giusta.
      const ownTab = (matching = false) => list.find((item) => isOwn(item) && (!matching || sameSession(item))) || null
      const userChoice = () => list.find((item) => item.id === latest.current.activeId) || list.find((item) => item.id === lastBrowserId.current) || list[0] || null
      const working = agent && (navigate || newTab)
      let target = null
      let skippedUserTab = false
      if (!newTab && reference !== undefined && reference !== null && String(reference).trim() !== '') {
        const key = String(reference).trim().toLowerCase().replace(/^(scheda|tab)\s*#?/, '')
        target = (/^\d+$/.test(key) ? list[Number(key) - 1] : null) || list.find((item) => item.id.toLowerCase().startsWith(key)) || null
        if (!target) throw new Error(t('Browser tab "{reference}" not found: use browser_tabs to see the open ones', { reference }))
        if (working && !isOwn(target)) { target = ownTab(true); skippedUserTab = true }
        else if (working && !sameSession(target)) target = ownTab(true)
      } else if (working) {
        target = ownTab(true)
      } else if (!newTab) {
        target = (agent && ownTab()) || userChoice()
      }
      let number = target ? list.indexOf(target) + 1 : 0
      if (!target) {
        if (!create && !newTab && !working) throw new Error(t('No browser tab is open: the user can open one (globe icon) or you can with web_open or web_search, if web browsing is enabled'))
        target = createBrowserTab()
        if (agent && isolated) target = { ...target, isolated: true }
        // Navigazione nascosta: la scheda dell'assistente non compare tra le schede e non passa in primo piano (la pagina si carica comunque).
        if (agent && hidden) target = { ...target, hidden: true }
        number = list.length + 1
        if (agent) agentBrowsers.current.ids.add(target.id)
        setTabs((current) => [...current, target])
      }
      // Una scheda nascosta torna in vista se l'utente passa alla navigazione con la pagina visibile.
      if (agent && !hidden && target.hidden) { const shownId = target.id; target = { ...target, hidden: false }; setTabs((current) => current.map((item) => (item.id === shownId ? { ...item, hidden: false } : item))) }
      lastBrowserId.current = target.id
      if (activate && !target.hidden) {
        if (agent) {
          if (agentBrowsers.current.previous === null) agentBrowsers.current.previous = latest.current.activeId
          agentBrowsers.current.touched.add(target.id)
        }
        setActiveId(target.id)
      }
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const controller = browserControllers.current.get(target.id)
        if (controller) return { controller, id: target.id, shortId: target.id.slice(0, 6), number, own: isOwn(target), skippedUserTab }
        await sleep(50)
      }
      throw new Error(t('The browser is not ready'))
    },
    // La scheda web in primo piano, se è una pagina che l'utente vede (non una scheda nascosta né quella di lavoro degli agenti MCP).
    async userBrowserTarget() {
      const { tabs: currentTabs, activeId: current } = latest.current
      const list = currentTabs.filter((item) => item.kind === 'browser' && item.id !== mcpBrowser.current.id)
      const target = list.find((item) => item.id === current && !item.hidden)
      if (!target) throw new Error(t('No web page is in front in OpenWriter: ask the user to bring the tab they mean forward'))
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const controller = browserControllers.current.get(target.id)
        if (controller) return { controller, id: target.id, shortId: target.id.slice(0, 6), number: list.indexOf(target) + 1, own: agentBrowsers.current.ids.has(target.id), skippedUserTab: false }
        await sleep(50)
      }
      throw new Error(t('The browser is not ready'))
    },
    // La scheda di lavoro degli agenti MCP: nascosta, riusata tra una chiamata e l'altra, chiusa dopo MCP_BROWSER_IDLE_MS senza uso. Un agente MCP lavora solo
    // qui: non legge né usa le schede dell'utente o dell'assistente. Se l'Isolamento web cambia, la scheda si riapre nella sessione giusta.
    async mcpBrowserTarget({ create = true, navigate = false } = {}) {
      const browsers = () => latest.current.tabs.filter((item) => item.kind === 'browser')
      const isolated = await webIsolationNow(electronAPI)
      let target = browsers().find((item) => item.id === mcpBrowser.current.id) || null
      if (target && Boolean(target.isolated) !== isolated) {
        mcpBrowser.current.id = null
        await workspaceRef.current.closeTab(target.id)
        target = null
      }
      if (!target) {
        if (!create && !navigate) throw new Error(t('No page is open in your working tab yet: open one with web_open or web_search'))
        target = { ...createBrowserTab(), hidden: true, ...(isolated ? { isolated: true } : {}) }
        mcpBrowser.current.id = target.id
        setTabs((current) => [...current, target])
      }
      clearTimeout(mcpBrowser.current.timer)
      mcpBrowser.current.timer = setTimeout(() => {
        const id = mcpBrowser.current.id
        mcpBrowser.current.id = null
        if (id && latest.current.tabs.some((item) => item.id === id)) workspaceRef.current.closeTab(id)
      }, MCP_BROWSER_IDLE_MS)
      const id = target.id
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const controller = browserControllers.current.get(id)
        if (controller) return { controller, id, shortId: id.slice(0, 6), number: Math.max(1, browsers().findIndex((item) => item.id === id) + 1), own: true, skippedUserTab: false }
        await sleep(50)
      }
      throw new Error(t('The browser is not ready'))
    },
    // Schermata della parte visibile del documento (se non è in primo piano lo porta davanti e attende il ridisegno).
    async captureDocument(relativePath) {
      const { tab } = toolBridge.getDocument(relativePath)
      if (latest.current.activeId !== tab.id) {
        setActiveId(tab.id)
        await sleep(500)
      }
      const element = document.querySelector(`[data-document-scroll="${tab.id}"]`)
      if (!element) throw new Error(t('The document is not visible'))
      const { x, y, width, height } = element.getBoundingClientRect()
      return { title: tab.title, image: await electronAPI.captureRect({ x, y, width, height }) }
    },
    // Schermata di una scheda del browser; se la scheda è fuori schermo e il risultato è vuoto la porta in primo piano e riprova.
    // Apre un indirizzo in una scheda del browser interno (per i link delle chiamate dell'assistente).
    openUrl(url) {
      if (/^https?:\/\//i.test(String(url))) workspaceRef.current.openBrowser(String(url))
    },
    // `selector`: un elemento della pagina per intero (CSS; `body` = tutta la pagina), in una o più immagini (`images`, `element`); senza, l'area visibile (`image`).
    // `mcp`: la scheda di lavoro degli agenti MCP (che non si porta mai in primo piano); `userTab`: la scheda web in primo piano dell'utente.
    async captureBrowser(reference, { selector = '', mcp = false, userTab = false } = {}) {
      const pick = (options) => toolBridge.getBrowser(userTab ? { userTab: true } : mcp ? { mcp: true, create: false } : { tab: reference, create: false, activate: false, agent: true, ...options })
      let target = await pick()
      const info = target.controller.info()
      const described = { number: target.number, shortId: target.shortId, title: info.title || t('untitled'), url: info.url }
      if (String(selector).trim()) {
        // L'errore del processo principale arriva con il prefisso di Electron ("Error invoking remote method…"): all'agente serve solo il motivo.
        const shot = await electronAPI.captureElement(await target.controller.webContentsId(), String(selector).trim())
          .catch((error) => { throw new Error(String(error?.message || error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')) })
        return { ...described, images: shot.images, element: { selector: String(selector).trim(), tag: shot.tag, width: shot.width, height: shot.height, truncated: shot.truncated } }
      }
      const capture = async () => electronAPI.captureWebview(await target.controller.webContentsId())
      let image
      try {
        image = await capture()
      } catch {
        target = mcp || userTab ? await pick() : await pick({ tab: target.id, activate: true, hidden: Boolean(latest.current.tabs.find((item) => item.id === target.id)?.hidden) })
        await sleep(600)
        image = await capture()
      }
      return { ...described, image }
    },
    // Crea un progetto per l'assistente: l'utente conferma e sceglie la cartella (nel processo principale); i documenti indicati vi vengono collegati, non copiati.
    async createProject({ name, documents }) {
      const paths = []
      for (const given of documents) {
        const { tab } = toolBridge.getDocument(given)
        if (!tab.filePath) throw new Error(t('The document "{relativePath}" is not saved on disk: ask the user to save it before linking it', { relativePath: given }))
        // Il collegamento punta al file: le modifiche ancora non salvate vanno prima su disco.
        if (tab.dirty && !(await workspaceRef.current.saveTab(tab.id))) throw new Error(t('The document "{relativePath}" could not be saved', { relativePath: given }))
        paths.push(tab.filePath)
      }
      return electronAPI.createProjectForAi({ name, documents: paths })
    },
    moveToCreatedProject: (info) => moveToCreatedProjectRef.current(info),
    // Punteggio registrato dall'assistente per un documento: si mostra nella barra del documento; si segna "da rifare" se il testo cambia.
    setAiScore(tab, data) {
      setTabs((current) => current.map((item) => (item.id === tab.id ? { ...item, aiScore: { ...data, at: new Date().toISOString(), stale: false } } : item)))
    },
    // Prima di una modifica dell'assistente si archivia il testo attuale, così è sempre recuperabile dalla cronologia.
    async snapshot(tab, editor) {
      if (!tab.filePath) return
      try {
        await electronAPI.addVersion(tab.filePath, editor.getMarkdown(), t('Before the AI edit'))
        setHistoryVersion((value) => value + 1)
      } catch (error) {
        console.warn('Versione di sicurezza non salvata', error)
      }
    },
    // Quando l'assistente aggiunge o rivede note, si apre la scheda Note per mostrarle.
    onNotesChanged: () => { setNotesVersion((value) => value + 1); setSideTab('notes') },
    onBookmarksChanged: () => { setBookmarksVersion((value) => value + 1); setSideTab('bookmarks') },
    // Testo attuale (Markdown) di un documento aperto, per il contesto della chat; null se l'editor non è pronto.
    documentFilePath(id) {
      return latest.current.tabs.find((tab) => tab.id === id)?.filePath || null
    },
    documentMarkdown(id) {
      const editor = latest.current.editors[id]
      return editor ? editor.getMarkdown() : null
    },
    // Accetta tutte le modifiche dell'assistente ancora da rivedere in un documento ("Approva per me": a fine lavoro, prima di salvare).
    acceptPending(id) {
      const editor = latest.current.editors[id]
      if (editor && !editor.isDestroyed && getPending(editor.state).length) acceptAll(editor)
    },
    // Salva un documento già associato a un file Markdown (usato a fine lavoro dell'assistente); gli altri restano modificati.
    // Le modifiche dell'assistente ancora da rivedere non si scrivono nel file: salvarle equivarrebbe ad accettarle al posto dell'utente.
    // Il documento resta modificato finché l'utente le accetta o le rifiuta e salva (`force`: solo per non perdere il lavoro, quando le schede stanno per essere sostituite).
    async saveDocument(id, { force = false } = {}) {
      const { tabs: currentTabs, editors: currentEditors } = latest.current
      const tab = currentTabs.find((item) => item.id === id)
      const editor = currentEditors[id]
      if (!tab?.filePath || !editor) return false
      if (!force && getPending(editor.state).length) return false
      const markdown = editor.getMarkdown()
      const savedDoc = editor.state.doc
      const saved = await workspaceRef.current.writeMarkdown(tab, markdown, false)
      if (!saved) return false
      workspaceRef.current.markSaved(id, saved.path, { changed: changedDuring(latest, id, markdown, savedDoc), synced: saved.content })
      setStatus(t('Saved'))
      return true
    },
    // Richiude un documento aperto dall'assistente, ma solo se non ha modifiche non salvate.
    async closeDocument(id) {
      await sleep(150)
      const tab = latest.current.tabs.find((item) => item.id === id)
      if (!tab || tab.dirty) return false
      workspaceRef.current.closeTab(id)
      return true
    },
    // A fine risposta si chiudono le schede del browser aperte dall'agente (senza che lo chieda; una che l'utente ha fissato resta, ormai è sua)
    // e si torna alla scheda che l'utente aveva davanti, anche se l'agente ne aveva portata in primo piano una sua.
    async closeAgentBrowsers() {
      const { ids, previous, touched } = agentBrowsers.current
      if (!ids.size && !touched.size) return
      const pinned = new Set(latest.current.tabs.filter((tab) => tab.pinned).map((tab) => tab.id))
      const closing = [...ids].filter((id) => !pinned.has(id))
      const wasTouched = touched.has(latest.current.activeId) || closing.includes(latest.current.activeId)
      ids.clear()
      touched.clear()
      agentBrowsers.current.previous = null
      for (const id of closing) await workspaceRef.current.closeTab(id)
      if (wasTouched && previous && latest.current.tabs.some((tab) => tab.id === previous)) setActiveId(previous)
    },
    onFilesChanged: () => setExplorerRefresh((value) => value + 1),
    onMemoryChanged: () => setMemoryVersion((value) => value + 1),
    // Un file è stato cestinato o spostato dall'assistente: le schede e l'esplora file si aggiornano come per il file manager.
    onPathChanged({ deleted, from, to }) {
      if (deleted) workspaceRef.current.pathDeleted(deleted)
      else workspaceRef.current.pathRenamed(from, to)
      setExplorerRefresh((value) => value + 1)
    },
    openFile: (absolutePath) => openFileRef.current?.(instructionPath(absolutePath, latest.current.project, latest.current.dataDirectory), { asDocument: true }),
    }
    return toolBridge
  }, [setSideTab])

  // Un agente esterno (server MCP) chiede di modificare un documento: si esegue sull'editor, con le modifiche "da rivedere" (accetta/rifiuta).
  useEffect(() => {
    if (!electronAPI?.onMcpRequest) return undefined
    return electronAPI.onMcpRequest(async ({ id, tool, args }) => {
      try {
        const text = await handleMcpRequest({ tool, args }, {
          api: electronAPI,
          toolBridge,
          project: latest.current.project,
          activate: setActiveId,
          notify: (title) => setStatus(t('An agent proposed changes to “{title}”: review them in the document', { title })),
          refreshNotes: () => setNotesVersion((value) => value + 1),
          openProject: (directory, options) => latest.current.openProject(directory, options),
          setStatus,
          // La richiesta parte nella chat dell'assistente, firmata col nome dell'agente (messaggio riconoscibile come non scritto dall'utente);
          // si risponde quando il messaggio è salvato, con l'id della chat e l'indice del messaggio.
          askAgent: ({ prompt, newChat, agent }) => new Promise((resolve) => {
            const timer = setTimeout(() => resolve('The request was sent but the assistant has not started yet (it is busy, or not configured in OpenWriter). It starts as soon as it is free: look for the chat with list_chats / read_chat.'), 60_000)
            const onStarted = ({ conversationId: chatId, messageIndex }) => {
              clearTimeout(timer)
              resolve(JSON.stringify({ started: true, chatId: chatId || null, messageIndex, note: 'The assistant is working in the app in the background. Follow it with read_chat (id = chatId; from = messageIndex shows the request and what comes after) and list_chats: lastRole "assistant" means it has answered.' }, null, 2))
            }
            setAssistantOpen(true)
            setChatRequest({
              id: Date.now(),
              text: prompt,
              newChat,
              onStarted,
              attachment: {
                label: t('Request from {agent} (MCP)', { agent }),
                detail: `This request was sent by an external coding agent (${agent}) through the OpenWriter MCP server, not written by the user. Carry it out with your tools, then reply with a short summary of what you did.`,
                source: 'mcp',
                agent,
              },
            })
          }),
        })
        electronAPI.answerMcp(id, { ok: true, text })
      } catch (error) {
        electronAPI.answerMcp(id, { ok: false, error: error.message || String(error) })
      }
    })
  }, [toolBridge])

  // Note del documento di contesto: lette dal disco e mostrate come evidenziazioni nell'editor.
  useEffect(() => {
    const path = contextTab?.filePath
    if (!workspaceRoot || !path) { setNotes([]); return undefined }
    let cancelled = false
    electronAPI.listNotes(path).then((list) => { if (!cancelled) setNotes(list) }).catch(() => { if (!cancelled) setNotes([]) })
    return () => { cancelled = true }
  }, [workspaceRoot, contextTab?.filePath, notesVersion])

  // Segnalibri del documento di contesto: letti dal disco e mostrati nell'editor (segno e sottolineatura).
  useEffect(() => {
    const path = contextTab?.filePath
    if (!workspaceRoot || !path) { setBookmarksState([]); return undefined }
    let cancelled = false
    electronAPI.listBookmarks(path).then((list) => { if (!cancelled) setBookmarksState(list) }).catch(() => { if (!cancelled) setBookmarksState([]) })
    return () => { cancelled = true }
  }, [workspaceRoot, contextTab?.filePath, bookmarksVersion])

  useEffect(() => {
    for (const tab of tabs) if (isDocument(tab)) setBookmarks(editors[tab.id], tab.id === contextTab?.id ? bookmarks : [], activeBookmarkId)
  }, [bookmarks, activeBookmarkId, editors, tabs, contextTab?.id])

  // Una nota che si chiude (risolta, accettata o rifiutata, anche dall'assistente) smette di essere "selezionata":
  // altrimenti resterebbe in elenco e nel testo anche con la vista "Aperte".
  const noteStatuses = useRef(new Map())
  useEffect(() => {
    const previous = noteStatuses.current
    const next = new Map(notes.map((note) => [note.id, note.status]))
    if (activeNoteId && previous.get(activeNoteId) === 'open' && next.get(activeNoteId) && next.get(activeNoteId) !== 'open') setActiveNoteId(null)
    noteStatuses.current = next
  }, [notes, activeNoteId])

  useEffect(() => {
    for (const tab of tabs) if (isDocument(tab)) setAnnotations(editors[tab.id], tab.id === contextTab?.id ? notes.filter((note) => noteIsShown(note, noteView, activeNoteId, foldText(noteSearch.trim()))) : [], activeNoteId)
  }, [notes, activeNoteId, noteView, noteSearch, editors, tabs, contextTab?.id])

  // DOCX o PDF aperti dal progetto: appena l'editor li ha caricati si salvano come Markdown con lo stesso nome, e la scheda passa a quel file.
  const converting = useRef(new Set())
  useEffect(() => {
    for (const tab of tabs) {
      const editor = editors[tab.id]
      if (!tab.convertTo || !editor || converting.current.has(tab.id)) continue
      converting.current.add(tab.id)
      electronAPI.saveMarkdown({ filePath: tab.convertTo, markdown: editor.getMarkdown(), saveAs: false, returnContent: true })
        .then((result) => {
          const saved = saveResult(result, reportBackupFailure)
          if (saved) { workspaceRef.current.markSaved(tab.id, saved.path, { synced: saved.content }); setStatus(t('Converted to Markdown: {name}', { name: baseName(saved.path) })) }
          else setTabs((current) => current.map((item) => (item.id === tab.id ? { ...item, convertTo: undefined } : item)))
        })
        .catch((error) => {
          console.error(error)
          setStatus(t('Could not convert the document to Markdown'))
          setTabs((current) => current.map((item) => (item.id === tab.id ? { ...item, convertTo: undefined } : item)))
        })
        .finally(() => converting.current.delete(tab.id))
    }
  }, [tabs, editors])

  // «Converti in Markdown» sull'originale DOCX/PDF aperto in sola lettura: si crea il Markdown con lo stesso nome (se esiste già, si apre quello, senza toccarlo)
  // e la scheda passa a quel file (vedi l'effetto qui sopra, che salva appena l'editor è pronto).
  const convertOriginal = useCallback(async (id) => {
    const tab = latest.current.tabs.find((item) => item.id === id)
    if (!tab?.sourcePath || !/\.(docx|pdf)$/i.test(tab.sourcePath)) return
    const markdownPath = tab.sourcePath.replace(/\.[^.\\/]+$/, '.md')
    // Il processo principale restituisce il Markdown già esistente con quel nome (da non sovrascrivere), altrimenti l'originale.
    const found = await electronAPI.openDocumentPath(tab.sourcePath).catch(() => null)
    if (!found) { setStatus(t('Could not open the file')); return }
    if (found.format === 'markdown') { await workspaceRef.current.openLoaded(found); setStatus(t('A Markdown with this name already exists: it was opened')); return }
    setTabs((current) => current.map((item) => (item.id === id ? { ...item, convertTo: markdownPath, readOnly: undefined } : item)))
  }, [])
  // Il PDF originale nel lettore del browser (scheda del browser con un indirizzo file://).
  const viewPdfFile = useCallback((filePath) => {
    const local = String(filePath).replace(/\\/g, '/').replace(/^\/+/, '')
    workspaceRef.current.openBrowser(`file:///${encodeURI(local).replace(/#/g, '%23').replace(/\?/g, '%3F')}`)
  }, [])
  const viewPdf = useCallback((tab) => viewPdfFile(tab.sourcePath), [viewPdfFile])
  // Dal pulsante della scheda del browser su un PDF locale: crea (o apre, se esiste già) il Markdown con lo stesso nome.
  const convertPdfFromBrowser = useCallback((filePath) => { openFileRef.current?.(filePath, { asDocument: true }) }, [])

  const selectBookmark = useCallback((id) => {
    setActiveBookmarkId(id)
    setSideTab('bookmarks')
  }, [setSideTab])

  const selectNote = useCallback((id) => {
    setActiveNoteId(id)
    setSideTab('notes')
  }, [setSideTab])

  // Brano selezionato da discutere con l'assistente: entra nel contesto della chat (nuova o aperta) senza partire, la domanda la scrive l'utente.
  const discussPassage = useCallback((passage, { newChat }) => {
    setAssistantOpen(true)
    setChatRequest({ id: Date.now(), passage, newChat })
  }, [])

  // "Riquadro" del browser: la parte di pagina tracciata dall'utente diventa un'immagine allegata alla chat dell'assistente (si apre se è chiusa), senza inviare nulla.
  // `shot.label`: come si chiama l'immagine nella chat (altrimenti «Riquadro di …»).
  const sendRegionToChat = useCallback((shot) => {
    setAssistantOpen(true)
    setChatRequest({ id: Date.now(), image: shot })
    setStatus(t('Region attached to the assistant chat'))
  }, [])

  // «Seleziona tutto» (menu Modifica, Ctrl+A) agisce solo sul riquadro in uso, mai sull'intera finestra: in un campo di testo o nell'editor, il suo contenuto;
  // dove c'è già una selezione, la zona di testo che la contiene (la chat); altrimenti la scheda in primo piano (pagina del browser o documento); altrove niente.
  const selectAllInActivePane = useCallback(async () => {
    const focused = document.activeElement
    if (focused && (focused.isContentEditable || /^(INPUT|TEXTAREA)$/.test(focused.tagName))) { electronAPI.editAction('selectAll'); return }
    const selection = window.getSelection()
    const anchor = selection?.anchorNode
    const scope = (anchor?.nodeType === 1 ? anchor : anchor?.parentElement)?.closest?.('[data-select-scope]') || focused?.closest?.('[data-select-scope]')
    if (scope) {
      const range = document.createRange()
      range.selectNodeContents(scope)
      selection.removeAllRanges()
      selection.addRange(range)
      return
    }
    // Il focus è su un controllo (albero dei file, pulsante, elenco): non c'è un testo da selezionare.
    if (focused && focused !== document.body) return
    const { tabs: currentTabs, activeId: currentActive, editors: currentEditors } = latest.current
    const tab = currentTabs.find((item) => item.id === currentActive)
    if (!tab) return
    if (tab.kind === 'browser') {
      const controller = browserControllers.current.get(tab.id)
      if (controller) electronAPI.browserContextAction({ contentsId: await controller.webContentsId(), action: 'selectAll' }).catch(() => {})
      return
    }
    if (isLive(tab) && currentEditors[tab.id] && !currentEditors[tab.id].isDestroyed) currentEditors[tab.id].chain().focus(null, { scrollIntoView: false }).selectAll().run()
  }, [])

  // Ctrl+A fuori dai campi di testo: Chromium selezionerebbe da solo l'intera pagina (albero dei file, chat, editor insieme), e il comando del menu
  // arriverebbe a cose fatte. Il tasto si intercetta qui: la selezione nativa si ferma e decide selectAllInActivePane.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || String(event.key).toLowerCase() !== 'a') return
      const focused = document.activeElement
      if (focused && (focused.isContentEditable || /^(INPUT|TEXTAREA)$/.test(focused.tagName))) return
      event.preventDefault()
      selectAllInActivePane()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectAllInActivePane])

  // Un clic dentro una pagina del browser non arriva alla finestra: il menu contestuale aperto si chiude comunque.
  useEffect(() => {
    if (!electronAPI?.onBrowserPointerDown) return undefined
    return electronAPI.onBrowserPointerDown(() => setContextMenu(null))
  }, [])

  const [exportDocumentsOpen, setExportDocumentsOpen] = useState(false)
  const openExportDocuments = useCallback(() => setExportDocumentsOpen(true), [])
  useDocumentFileCommands({ activeTab, getEditor, workspace, onStatusChange: setStatus, onSelectAll: selectAllInActivePane, onExportDocuments: openExportDocuments })

  const openFileRef = useRef(null)

  // Ctrl+clic su un collegamento del documento: file locale (si apre in una scheda), indirizzo web (nel browser di sistema) o ancora.
  // Va al punto di un documento indicato da `#nome`: un segnalibro, o un titolo con quel nome. `filePath` vuoto = il documento in primo piano.
  // Se il documento si sta ancora aprendo, aspetta che l'editor sia pronto (fino a 4 secondi).
  async function goToFragment(filePath, fragment, origin = null) {
    if (!fragment) return
    const deadline = Date.now() + 4000
    for (;;) {
      const { tabs: currentTabs, editors: currentEditors, activeId: currentActive } = latest.current
      const tab = filePath
        ? currentTabs.find((item) => isLive(item) && (samePath(item.filePath, filePath) || samePath(item.sourcePath, filePath)))
        : currentTabs.find((item) => item.id === currentActive && isLive(item))
      const editor = tab && currentEditors[tab.id]
      if (editor && !editor.isDestroyed) {
        const list = tab.filePath ? await electronAPI.listBookmarks(tab.filePath).catch(() => []) : []
        const found = findFragmentTarget(editor, list, fragment)
        if (!found) { setStatus(t('Nothing named "{name}" in this document', { name: fragment })); return }
        if (origin) rememberPlace(origin)
        setActiveId(tab.id)
        const match = list.find((item) => item.name.toLowerCase() === fragment.toLowerCase())
        if (match) setActiveBookmarkId(match.id)
        editor.chain().focus().setTextSelection({ from: found.from, to: found.to }).scrollIntoView().run()
        return
      }
      if (Date.now() > deadline) return
      await sleep(100)
    }
  }

  // Ricerca sul web nel browser integrato (la scheda in primo piano o l'ultima usata, altrimenti una nuova): l'assistente può poi leggere la pagina e agire.
  async function searchInBrowser(query) {
    try {
      const browser = await toolBridge.getBrowser({ create: true, activate: true })
      const words = String(query).trim().replace(/\s+/g, ' ').slice(0, 300)
      if (words) await browser.controller.open(`https://duckduckgo.com/?q=${encodeURIComponent(words)}`)
    } catch (reason) {
      setStatus(reason.message || String(reason))
    }
  }
  // Cronologia dei salti: seguendo un collegamento (ancora, titolo, altro documento) o scegliendo una voce dei pannelli laterali, il punto di partenza si ricorda
  // (scheda, cursore, scorrimento); Indietro / Avanti (Alt+←/→, Cmd+[ / ], il tasto indietro del mouse) ci tornano.
  const jumps = useRef({ back: [], forward: [] })
  function currentPlace() {
    const { tabs: currentTabs, editors: currentEditors, activeId: currentActive } = latest.current
    const tab = currentTabs.find((item) => item.id === currentActive && isLive(item))
    const editor = tab && currentEditors[tab.id]
    if (!editor || editor.isDestroyed) return null
    return { tabId: tab.id, from: editor.state.selection.from, scrollTop: editor.view.dom.closest('[data-document-scroll]')?.scrollTop ?? 0 }
  }
  function rememberPlace(place = currentPlace()) {
    if (!place) return
    const last = jumps.current.back.at(-1)
    if (!(last && last.tabId === place.tabId && last.from === place.from)) jumps.current.back = [...jumps.current.back, place].slice(-50)
    jumps.current.forward = []
  }
  function restorePlace(place) {
    const tab = latest.current.tabs.find((item) => item.id === place.tabId && isLive(item))
    const editor = tab && latest.current.editors[tab.id]
    if (!editor || editor.isDestroyed) return false
    setActiveId(tab.id)
    editor.chain().setTextSelection(Math.min(place.from, editor.state.doc.content.size)).run()
    // La scheda può essere appena tornata visibile: lo scorrimento si ripristina dopo il disegno.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (editor.isDestroyed) return
      editor.commands.focus(null, { scrollIntoView: false })
      const scroller = editor.view.dom.closest('[data-document-scroll]')
      if (scroller) scroller.scrollTop = place.scrollTop
    }))
    return true
  }
  function goThroughJumps(direction) {
    const from = direction === 'back' ? jumps.current.back : jumps.current.forward
    const to = direction === 'back' ? jumps.current.forward : jumps.current.back
    while (from.length) {
      const place = from.pop()
      const here = currentPlace()
      if (restorePlace(place)) { if (here) to.push(here); return }
    }
  }
  const jumpsRef = useRef(null)
  jumpsRef.current = goThroughJumps

  // Un indirizzo web si apre nel browser integrato, in una scheda nuova (la pagina che c'è già non si perde); il pulsante della scheda lo apre nel browser di sistema.
  async function openInBrowserTab(url) {
    try {
      const browser = await toolBridge.getBrowser({ newTab: true, activate: true })
      await browser.controller.open(url)
    } catch (reason) {
      console.error(reason)
      electronAPI.openLink(url)
    }
  }

  function openLink(target) {
    // Il punto di partenza si ricorda adesso: aprendo un altro documento la scheda attiva cambia prima dell'arrivo.
    const origin = currentPlace()
    if (target.kind === 'anchor') goToFragment(null, target.fragment, origin)
    else if (target.kind === 'file') openFromExplorer(target.path).then(() => { if (!target.fragment) rememberPlace(origin); return goToFragment(target.path, target.fragment, origin) })
    else if (target.kind === 'external') openInBrowserTab(target.url)
    else if (target.kind === 'search') searchInBrowser(target.query)
    else if (target.kind === 'unresolved') setStatus(t('Save the document first to follow relative links'))
  }
  const workspaceRef = useRef(null)

  // Documenti aperti con modifiche da salvare e già associati a un file (gli altri chiederebbero dove salvare, uno per uno).
  // Un documento con modifiche dell'assistente ancora da rivedere conta come da salvare anche se il testo coincide col file: salvandolo si accettano.
  const hasPendingEdits = (tab) => { const editor = latest.current.editors[tab.id]; return Boolean(editor && !editor.isDestroyed && getPending(editor.state).length) }
  const unsavedTabs = (currentTabs) => currentTabs.filter((tab) => (isLive(tab) && tab.filePath && (tab.dirty || hasPendingEdits(tab))) || (tab.kind === 'text' && tab.dirty && tab.textPath))

  // Salva tutte le schede modificate. Le modifiche dell'assistente ancora da rivedere si accettano: con conferma, perché è una scelta irreversibile
  // per il segno "da rivedere" (il testo precedente resta comunque nella cronologia).
  async function saveAllTabs() {
    const { tabs: currentTabs, editors: currentEditors } = latest.current
    const targets = unsavedTabs(currentTabs).filter((tab) => tab.kind === 'text' || currentEditors[tab.id])
    const skipped = currentTabs.filter((tab) => isLive(tab) && tab.dirty && !tab.filePath).length
    if (!targets.length) { setStatus(t('No documents to save')); return }
    const pending = targets.filter((tab) => tab.kind !== 'text' && getPending(currentEditors[tab.id].state).length)
    if (pending.length) {
      const message = t('Save {count} documents? {pending} of them have edits by the assistant still to review: saving accepts them all.', { count: targets.length, pending: pending.length })
      if (!(await dialogsRef.current.confirm(message, { confirmLabel: t('Save and accept all') }))) return
    }
    let saved = 0
    for (const tab of targets) {
      if (tab.kind === 'text') { if (await workspaceRef.current.saveText(tab.id)) saved += 1; continue }
      const editor = latest.current.editors[tab.id]
      if (!editor) continue
      if (getPending(editor.state).length) acceptAll(editor)
      if (await workspaceRef.current.saveTab(tab.id)) saved += 1
    }
    setStatus(skipped
      ? t('Saved {count} documents; {skipped} not saved yet (they have no file)', { count: saved, skipped })
      : t('Saved {count} documents', { count: saved }))
  }
  workspaceRef.current = workspace

  // `options`: { preview, permanent } valgono per le schede (vedi openDocument); il resto (es. { original }) va al processo principale.
  async function openFromExplorer(filePath, options) {
    const { preview, permanent, asDocument, ...ipcOptions } = options || {}
    // L'assistente e gli agenti (`asDocument`) lavorano sul testo: per un DOCX/PDF serve un Markdown modificabile, che l'utente invece non ottiene finché non lo chiede.
    if (asDocument) ipcOptions.convert = true
    // Un'immagine si apre nella scheda di visualizzazione, senza passare dal lettore dei documenti.
    if (isImageFile(filePath)) { workspace.openImage(filePath, { preview, permanent }); return }
    // Un PDF si apre come anteprima nel lettore del browser; il Markdown si crea solo con «Converti in Markdown» (o se lo chiede l'assistente).
    if (!asDocument && /\.pdf$/i.test(filePath)) { viewPdfFile(filePath); return }
    // Un file che non è un documento si apre nel lettore testuale; chi lavora sui documenti (l'assistente, gli agenti: `asDocument`) lo apre come prima.
    if (!asDocument && !DOCUMENT_FILE.test(filePath)) { await workspace.openText(filePath, { preview, permanent }); return }
    // Se la lettura (o la conversione di un DOCX/PDF) richiede tempo, dopo un attimo compare il riquadro di attesa.
    const timer = setTimeout(() => setLargeLoading(t('Opening “{name}”…', { name: baseName(filePath) })), 300)
    try {
      const document = await electronAPI.openDocumentPath(filePath, ipcOptions)
      clearTimeout(timer)
      await workspace.openLoaded(document, { preview, permanent })
    } catch (error) {
      console.error(error)
      setStatus(t('Could not open the file'))
    } finally {
      clearTimeout(timer)
      setTimeout(() => setLargeLoading(null), 0)
    }
  }

  openFileRef.current = openFromExplorer

  // Documenti aperti dal sistema (doppio clic su un .md, "Apri con"): quelli arrivati prima dell'avvio, poi quelli successivi.
  useEffect(() => {
    if (!ready || !electronAPI?.onExternalDocument) return undefined
    const open = (document) => workspaceRef.current.openLoaded(document)
    electronAPI.takeExternalDocuments().then((list) => list.forEach(open)).catch((error) => console.error(error))
    // Cartelle passate all'app (voce «Apri come progetto OpenWriter»): si apre il progetto e si passa ai suoi file.
    // Con uno spazio di lavoro attivo di cui il progetto non fa parte, si chiede dove aggiungerlo: lo spazio attuale (predefinito), un altro (lo aggiunge e passa a quello),
    // o nessuno (resta solo tra tutti i progetti). Annullare vale «nessuno»: il progetto si apre lo stesso.
    const openFolder = async (directory) => {
      let state = null
      try { state = await electronAPI.listWorkspaces() } catch { /* senza spazi di lavoro si apre e basta */ }
      const current = state?.workspaces.find((item) => item.id === state.active)
      if (!current || current.projects.some((known) => samePath(known, directory))) return showFiles(openProject(directory))
      const picked = await dialogsRef.current.radio(t('Where do you want to add “{name}”?', { name: baseName(directory) }), [
        { value: current.id, label: t('{name} (current)', { name: current.name }) },
        ...state.workspaces.filter((item) => item.id !== current.id).map((item) => ({ value: item.id, label: item.name })),
        { value: 'none', label: t('Only in All projects'), description: t('It will not belong to any workspace.') },
      ], { initial: current.id, confirmLabel: t('Open') })
      const choice = picked || 'none'
      const opened = await showFiles(openProject(directory, { join: false }))
      if (opened && choice !== 'none') {
        try {
          await electronAPI.addProjectToWorkspace(choice, directory)
          if (choice !== current.id) await electronAPI.setActiveWorkspace(choice)
        } catch (error) { console.error(error) }
      }
      return opened
    }
    electronAPI.takeExternalProjects?.().then((list) => list.forEach(openFolder)).catch((error) => console.error(error))
    const stopProjects = electronAPI.onExternalProject?.(openFolder)
    const stopDocuments = electronAPI.onExternalDocument(open)
    return () => { stopDocuments?.(); stopProjects?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ci si sottoscrive quando l'app è pronta: `openProject` e `showFiles` dipendono solo da funzioni stabili e da setter
  }, [ready])

  useEffect(() => {
    if (!ready || !electronAPI?.getSemanticStatus || getPreference('openwriter.localModelsIntro')) return undefined
    let cancelled = false
    electronAPI.getSemanticStatus().then((status) => {
      if (cancelled) return
      if (status?.packs?.cpu?.state === 'ready' || status?.packs?.gpu?.state === 'ready' || status?.allowed === false) setPreference('openwriter.localModelsIntro', 'done')
      else setModelsIntroOpen(true)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [ready])

  const openDocuments = useMemo(() => tabs.filter(isLive).map((item) => ({ id: item.id, title: item.title, filePath: item.filePath || null })), [tabs])

  // Caricamento (avvio o cambio di progetto): una schermata che lo dice, non una pagina vuota. La rotellina gira sul compositore, anche quando il resto è occupato.
  if (!ready) {
    return (
      <div role="status" aria-live="polite" className="flex h-screen flex-col items-center justify-center gap-3 bg-slate-950 text-sm text-slate-400">
        <Loader2 size={28} className="animate-spin text-accent-400" />
        <span>{t('Loading the project…')}</span>
      </div>
    )
  }

  // Larghezze dei pannelli laterali: quelle scelte dall'utente, ridotte solo se la finestra è troppo stretta.
  const leftVisible = Boolean(sideTab)
  const rightVisible = assistantOpen
  const widths = fitLayout(layout, { windowWidth, leftVisible, rightVisible })
  const resizeContext = (side) => ({ windowWidth, otherWidth: side === 'left' ? widths.right : widths.left, otherVisible: side === 'left' ? rightVisible : leftVisible })
  // Il riferimento si aggiorna subito (non al prossimo rendering): al rilascio del mouse il salvataggio deve vedere l'ultimo valore.
  const resizePanel = (side) => (value) => {
    const next = { ...layoutRef.current, [side]: clampWidth(side, value, resizeContext(side)) }
    layoutRef.current = next
    setLayout(next)
  }
  const commitLayout = () => saveLayout(layoutRef.current)

  return (
    <ContextMenuContext.Provider value={setContextMenu}>
      <div className="flex h-screen overflow-clip bg-slate-950 text-slate-100">
        <ActivityBar
          badges={{ memory: memoryPending }}
          activeTab={sideTab}
          onSelect={(id) => setSideTab((current) => (current === id ? null : id))}
          onSettings={() => openSettings()}
          update={updateRelease}
          onUpdate={() => { setAboutCheck(false); setAboutOpen(true) }}
        />
        {sideTab && (
          <aside style={{ width: widths.left }} className="relative flex shrink-0 flex-col border-r border-slate-800 bg-slate-900/60">
            <PanelResizer side="left" label={t('Side panel width')} width={widths.left} min={PANELS.left.min} max={maxWidthFor('left', resizeContext('left'))} defaultWidth={PANELS.left.default} onChange={resizePanel('left')} onCommit={commitLayout} />
            <div className="flex items-center justify-between gap-2 pb-1 pr-3">
              {/* La scheda File non ha un titolo (l'albero si riconosce da sé): al suo posto, su tutta la riga, si cambia lo spazio di lavoro attivo, che limita anche la tendina dei progetti. */}
              {sideTab === 'files'
                ? <div className="min-w-0 flex-1 pl-2.5 pt-2"><WorkspaceSelector fullWidth /></div>
                : <h2 className="min-w-0 truncate px-3 pt-3 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">{sideTabs.find((item) => item.id === sideTab)?.label}</h2>}
              {/* Le azioni del pannello (per ora «Apri cartella» dei progetti) stanno a destra del titolo: vedi SettingsActions.jsx. */}
              <div ref={setSideActions} className="flex shrink-0 items-center gap-1.5 pt-2 empty:hidden" />
            </div>
            {sideTab === 'projects' && <SettingsActionsContext.Provider value={sideActions}><ProjectsPanel project={project} onMove={moveProject} onOpenFile={(file) => openFromExplorer(file)} onOpen={(directory) => showFiles(openProject(directory))} onChoose={() => showFiles(chooseProject())} onSettingsChanged={() => setSettingsVersion((value) => value + 1)} onListChanged={() => setProjectsVersion((value) => value + 1)} /></SettingsActionsContext.Provider>}
            {sideTab === 'files' && (
              <FileExplorer project={project} activePath={activeTab?.kind === 'image' ? activeTab.imagePath : activeTab?.kind === 'text' ? activeTab.textPath : contextTab?.sourcePath} refreshToken={explorerRefresh} expandedPaths={expandedPaths} onToggle={toggleExpanded} onChooseProject={chooseProject} onOpenProject={(directory) => showFiles(openProject(directory))} onOpenFile={openFromExplorer} onStatus={setStatus} onRenamed={workspace.pathRenamed} onDeleted={workspace.pathDeleted} onSettingsChanged={() => setSettingsVersion((value) => value + 1)} settingsVersion={settingsVersion} command={explorerCommand} onCommandHandled={() => setExplorerCommand(null)} onFileCommand={runFileCommand} />
            )}
            {sideTab === 'outline' && <OutlinePanel editor={editors[contextTab?.id]} onJump={rememberPlace} />}
            {sideTab === 'anchors' && <AnchorsPanel editor={editors[contextTab?.id]} onJump={rememberPlace} />}
            {sideTab === 'notes' && (editors[contextTab?.id]
              ? <NotesPanel noteView={noteView} onNoteViewChange={(view) => { setNoteView(view); setActiveNoteId(null) }} search={noteSearch} onSearchChange={setNoteSearch} tab={contextTab} editor={editors[contextTab.id]} project={workspaceRoot} notes={notes} activeNoteId={activeNoteId} onSelectNote={setActiveNoteId} onChanged={() => setNotesVersion((value) => value + 1)} onStatus={setStatus} onAskAi={(text, attachment) => { setAssistantOpen(true); setChatRequest({ id: Date.now(), text, attachment }) }} />
              : <p className="px-3 py-3 text-xs text-slate-500">{t('No document open.')}</p>)}
            {sideTab === 'bookmarks' && (editors[contextTab?.id]
              ? <BookmarksPanel tab={contextTab} editor={editors[contextTab.id]} project={workspaceRoot} bookmarks={bookmarks} activeId={activeBookmarkId} onSelect={setActiveBookmarkId} onChanged={() => setBookmarksVersion((value) => value + 1)} onStatus={setStatus} onAskAi={(text, attachment) => { setAssistantOpen(true); setChatRequest({ id: Date.now(), text, attachment }) }} onOpenBookmark={(path, name) => openLink({ kind: 'file', path, fragment: name })} />
              : <p className="px-3 py-3 text-xs text-slate-500">{t('No document open.')}</p>)}
            {sideTab === 'memory' && <MemoryPanel project={workspaceRoot} memoryVersion={memoryVersion} onChanged={() => setMemoryVersion((value) => value + 1)} activePath={contextTab?.filePath ? relativeToProject(project, contextTab.filePath) : null} onOpenFile={(relative) => openFromExplorer(`${project}/${relative}`)} onStatus={setStatus} />}
            {sideTab === 'web' && <WebReferencesPanel project={workspaceRoot} version={webRefsVersion} onOpenUrl={(url) => workspace.openBrowser(url)} onOpenFile={(file) => openFromExplorer(file)} onChanged={() => setWebRefsVersion((value) => value + 1)} onStatus={setStatus} />}
            {sideTab === 'info' && <InfoPanel tab={contextTab} editor={editors[contextTab?.id]} project={workspaceRoot} historyVersion={historyVersion} openNotes={notes.filter((note) => note.status === 'open').length} bookmarkCount={bookmarks.length} />}
            {sideTab === 'history' && (
              <HistoryPanel tab={contextTab} editor={editors[contextTab?.id]} project={workspaceRoot} historyVersion={historyVersion} onChanged={() => setHistoryVersion((value) => value + 1)} onStatus={setStatus} />
            )}
          </aside>
        )}
        <main className="flex min-w-0 flex-1 flex-col">
          <div className={homeOpen ? 'hidden' : 'contents'}>
          <TabBar tabs={tabs.filter((tab) => !tab.hidden)} onPromote={workspace.promoteTab} unsavedCount={unsavedTabs(tabs).length} onSaveAll={saveAllTabs} activeId={activeTab?.id ?? null} onSelect={setActiveId} onClose={workspace.closeTab} onTogglePin={workspace.togglePin} onMove={workspace.moveTab} onNew={workspace.newTab} onNewBrowser={workspace.openBrowser} assistantOpen={assistantOpen} onToggleAssistant={() => setAssistantOpen((open) => !open)} />
          <section className="flex min-h-0 flex-1 flex-col bg-slate-900">
            {!tabs.length && (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-slate-500">
                <p>{t('No document open.')}</p>
                <div className="flex gap-2">
                  <button type="button" className="rounded border border-slate-700 px-3 py-1.5 text-slate-300 transition hover:bg-slate-800" onClick={workspace.newTab}>{t('New document')}</button>
                  <button type="button" className="rounded border border-slate-700 px-3 py-1.5 text-slate-300 transition hover:bg-slate-800" onClick={async () => { const document = await electronAPI.openDocument(); if (document) await workspace.openLoaded(document) }}>{t('Open…')}</button>
                </div>
              </div>
            )}
            {tabs.map((tab) => (tab.kind === 'image'
              ? <ImagePane key={tab.id} tab={tab} active={tab.id === activeTab?.id} onStatus={setStatus} onInteract={workspace.promoteTab} onNavigate={workspace.changeImage} />
              : tab.kind === 'text'
              ? <TextPane key={tab.id} tab={tab} active={tab.id === activeTab?.id} findRequest={findRequest} lineNumbers={textLineNumbers} onToggleLineNumbers={toggleTextLineNumbers} onRegister={registerTextBuffer} onDirty={workspace.markDirty} onClean={workspace.markClean} onSave={async () => { if (await workspace.saveText(tab.id)) setStatus(t('Saved')) }} onInteract={workspace.promoteTab} onStatus={setStatus} />
              : tab.kind === 'browser'
              ? <BrowserPane key={tab.id} onBackupFailure={reportBackupFailure} tab={tab} onConvertPdf={convertPdfFromBrowser} active={tab.id === activeTab?.id} onRegister={registerBrowser} onTitle={workspace.setTitle} onStatus={setStatus} onScreenshot={() => setExplorerRefresh((value) => value + 1)} onRegion={sendRegionToChat} onOpenTab={(url, options) => workspace.openBrowser(url, { ...options, afterId: tab.id, isolated: Boolean(tab.isolated) })} onAskAboutText={(passage, newChat) => discussPassage(passage, { newChat })} onSaved={(saved) => { setExplorerRefresh((value) => value + 1); openFromExplorer(saved) }} webRefsVersion={webRefsVersion} onWebRefsChanged={() => setWebRefsVersion((value) => value + 1)} />
              : (mountedTabs.current.has(tab.id) || tab.dirty || tab.pending)
              ? <DocumentPane key={tab.id} tab={tab} project={project} onReopen={() => workspace.reopenTab(tab.id)} onOpenFull={() => workspace.openFull(tab.id)} onFocusOwner={tab.heldElsewhere ? () => electronAPI.documents?.focusOwner(tab.filePath) : null} onExtractImages={() => workspace.extractImages(tab.sourcePath)} onConvert={() => convertOriginal(tab.id)} onViewPdf={() => viewPdf(tab)} onSave={async () => { if (await workspace.saveWithReview(tab.id)) setStatus(t('Saved')) }} onOpenLink={openLink} onStatus={setStatus} active={tab.id === activeTab.id} findRequest={findRequest} onReady={registerEditor} onDirty={workspace.markDirty} onClean={workspace.markClean} onDismissNotice={() => workspace.dismissExternalNotice(tab.id)} onInteract={workspace.promoteTab} onPendingRestored={workspace.clearPendingData} onPendingChange={workspace.pendingChanged} onCheckAi={() => workspace.requestAiCheck(tab.id)} onNoteSelect={selectNote} onBookmarkSelect={selectBookmark} onDiscuss={discussPassage} />
              : null))}
          </section>
          </div>
          {(homeOpen || homeSeen) && <div className={homeOpen ? 'contents' : 'hidden'}><ProjectsHome project={project} visible={homeOpen} projectsVersion={projectsVersion} onOpenProject={openFromHome} onOpenResult={openHomeResult} onMove={moveProject} onOpenFile={(file) => openFromExplorer(file)} onSettingsChanged={() => setSettingsVersion((value) => value + 1)} /></div>}
          <ToastHost />
          <BrowserAuthDialog />
          {largeLoading && (
            <div role="status" aria-live="polite" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
              <div className="flex max-w-sm items-center gap-3 rounded-xl border border-slate-700 bg-slate-900 px-5 py-4 text-sm text-slate-200 shadow-xl">
                <Loader2 size={20} className="shrink-0 animate-spin text-accent-400" />
                <span>{largeLoading}</span>
              </div>
            </div>
          )}
          <footer className="flex shrink-0 items-center justify-between gap-4 border-t border-slate-800 bg-slate-950 px-3 py-1 text-xs text-slate-500">
            <span className="truncate" title={project || ''}>{project ? t('Project: {project}', { project }) : t('No project')}</span>
            <span className="flex shrink-0 items-center gap-4">
              <IndexProgress project={project} />
              <span>{status}</span>
              {activeTab?.kind === 'text' && !homeOpen && <TextFormatStatus tab={activeTab} onChange={(changes) => workspace.setTextFormat(activeTab.id, changes)} />}
            </span>
          </footer>
        </main>
        {/* Sempre montato: chiudere il pannello non interrompe una richiesta in corso. */}
        <aside style={{ width: widths.right }} className={assistantOpen && !homeOpen ? 'relative flex min-w-0 shrink-0 flex-col overflow-hidden border-l border-slate-800 bg-slate-900/60' : 'hidden'}>
          {assistantOpen && <PanelResizer side="right" label={t('Assistant width')} width={widths.right} min={PANELS.right.min} max={maxWidthFor('right', resizeContext('right'))} defaultWidth={PANELS.right.default} onChange={resizePanel('right')} onCommit={commitLayout} />}
          <AiChatPanel
            editor={editors[contextTab?.id]}
            contextTab={contextTab}
            openDocuments={openDocuments}
            contextPins={contextPins}
            onContextPinsChange={setContextPins}
            toolBridge={toolBridge}
            request={chatRequest} onRequestHandled={() => setChatRequest(null)}
            onOpenNote={selectNote}
            project={workspaceRoot}
            loose={!project}
            settingsVersion={settingsVersion}
            conversationId={conversationId}
            onConversationChange={setConversationId}
            onOpenSettings={() => openSettings('ai')}
            onOpenProjects={() => setSideTab('projects')}
          />
        </aside>
      </div>
      {contextMenu && <ContextMenu x={contextMenu.x} y={contextMenu.y} items={contextMenu.items} above={contextMenu.above} onClose={() => setContextMenu(null)} />}
      {updateRelease && updateNoticeVisible && (
        <div className="fixed bottom-12 right-6 z-30 flex max-w-md items-center gap-4 rounded-xl border border-accent-500/50 bg-slate-900 p-4 text-sm shadow-xl">
          <div className="min-w-0">
            <strong className="block text-slate-50">{t('Update available: v{version}', { version: updateRelease.version })}</strong>
            <span className="block text-xs text-slate-400">{t('You are using v{current}.', { current: appVersion })}</span>
          </div>
          <button type="button" className="shrink-0 rounded-md bg-accent-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-accent-500" onClick={() => electronAPI.openRelease(updateRelease.url)}>{t('Download latest build')}</button>
          <button type="button" aria-label={t('Dismiss')} title={t('Dismiss')} className="shrink-0 text-slate-400 transition hover:text-accent-400" onClick={() => setUpdateNoticeVisible(false)}><X size={20} /></button>
        </div>
      )}
      {modelsIntroOpen && <FirstRunModelsDialog onClose={closeModelsIntro} />}
      {exportDocumentsOpen && <ExportDocumentsDialog onClose={() => setExportDocumentsOpen(false)} onDone={(result) => setStatus(t('Exported {count} documents to {path}', { count: result.files, path: result.path }))} />}
      {aboutOpen && <AboutDialog version={appVersion} release={updateRelease} checkOnOpen={aboutCheck} onCheck={() => checkForUpdate(false)} onClose={() => setAboutOpen(false)} />}
      {projectSettingsOpen && project && (
        <ProjectSettings
          path={project}
          label={t('Project settings')}
          onClose={() => { setProjectSettingsOpen(false); setSettingsVersion((value) => value + 1) }}
          onMove={moveProject}
          onEditContext={(file) => { setProjectSettingsOpen(false); setSettingsVersion((value) => value + 1); openFromExplorer(file) }}
          onChanged={() => setSettingsVersion((value) => value + 1)}
        />
      )}
      {screen === 'settings' && <SettingsScreen initialSection={settingsSection} project={project} version={appVersion} release={updateRelease} onCheckUpdate={() => checkForUpdate(false)} onBack={() => { setScreen('editor'); setSettingsVersion((value) => value + 1) }} />}
    </ContextMenuContext.Provider>
  )
}
