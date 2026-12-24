import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ContextMenuContext, modKey } from './ContextMenu.jsx'
import { subscribeAppearance } from '../appearance.js'
import { ArrowLeft, ArrowRight, BookOpen, Camera, Check, Clock, Copy, Crop, Download, ExternalLink, FileDown, FileText, KeyRound, Loader2, Minus, Moon, Paperclip, Plus, RotateCw, ShieldCheck, Star, Sun, X } from 'lucide-react'
import { FloatingButton, FloatingDivider } from './FloatingToolbar.jsx'
import { articleFileName, articleToMarkdown, extractArticle, readerDocument } from '../lib/readerMode.js'
import { saveFromController } from '../lib/webReferences.js'
import { rasterizeSvg } from '../lib/svgRaster.js'
import { isPrivateHost } from '../lib/webAddress.js'
import { t } from '../i18n/index.js'
import { saveResult } from '../lib/documentSave.js'
import { AGENT_PARTITION, BROWSER_PARTITION } from '../lib/webIsolation.js'

const SETTLE_MS = 700
const NAVIGATION_TIMEOUT_MS = 25000
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
// Una pagina web (http o https) di una rete locale o privata; about:blank e simili no.
const isPrivateUrl = (value) => { try { const url = new URL(value); return /^https?:$/.test(url.protocol) && isPrivateHost(url.hostname) } catch { return false } }

// Indirizzo digitato: URL completo, dominio senza protocollo oppure ricerca.
function toAddress(input) {
  const value = input.trim()
  if (/^https?:\/\//i.test(value)) return value
  if (/^[^\s]+\.[^\s]{2,}$/.test(value)) return `https://${value}`
  return `https://html.duckduckgo.com/html/?q=${encodeURIComponent(value)}`
}

// Proposte della barra degli indirizzi: le pagine della cronologia del progetto che corrispondono a quanto si scrive (indirizzo o titolo).
// I clic non tolgono il focus al campo (onMouseDown), così le frecce e Invio continuano a funzionare.
const MAX_SUGGESTIONS = 8

function rankSuggestions(entries, query) {
  const needle = query.trim().toLowerCase()
  if (!needle) return entries.slice(0, MAX_SUGGESTIONS)
  const score = (entry) => {
    const full = entry.url.toLowerCase()
    const url = full.replace(/^https?:\/\/(www\.)?/, '')
    if (url.startsWith(needle) || full.startsWith(needle)) return 0
    if (full.includes(needle)) return 1
    return String(entry.title || '').toLowerCase().includes(needle) ? 2 : 3
  }
  return entries.map((entry, index) => ({ entry, index, rank: score(entry) })).filter((item) => item.rank < 3).sort((left, right) => left.rank - right.rank || left.index - right.index).slice(0, MAX_SUGGESTIONS).map((item) => item.entry)
}

function Suggestions({ items, highlight, hasQuery, hasHistory, onPick, onRemove, onClear }) {
  return (
    <div role="listbox" aria-label={t('History')} className="absolute left-2 right-2 top-full z-20 mt-1 overflow-hidden rounded-lg border border-slate-700 bg-slate-900 py-1 shadow-xl" onMouseDown={(event) => event.preventDefault()}>
      {items.map((entry, index) => (
        <div key={entry.url} role="option" aria-selected={index === highlight} className={`group flex items-center gap-1 ${index === highlight ? 'bg-slate-700' : 'hover:bg-slate-800'}`}>
          <button type="button" tabIndex={-1} title={entry.url} className="min-w-0 flex-1 px-3 py-1.5 text-left" onClick={() => onPick(entry.url)}>
            <span className="block truncate text-sm text-slate-100">{entry.title || entry.url}</span>
            <span className="block truncate text-xs text-slate-500">{entry.url}</span>
          </button>
          <button type="button" tabIndex={-1} aria-label={t('Remove from history')} title={t('Remove from history')} className="mr-1 rounded p-1 text-slate-500 opacity-0 transition hover:text-slate-50 group-hover:opacity-100" onClick={() => onRemove(entry.url)}><X size={13} /></button>
        </div>
      ))}
      {!items.length && <p className="px-3 py-2 text-xs text-slate-500">{hasHistory ? t('No matching pages') : t('No pages visited yet in this project')}</p>}
      {!hasQuery && hasHistory && <button type="button" tabIndex={-1} className="mx-2 mt-1 rounded px-2 py-1 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-slate-50" onClick={onClear}>{t('Clear history')}</button>}
    </div>
  )
}

// Scheda browser basata su <webview> isolato. Registra un controller con cui l'assistente può navigare e leggere la pagina.
export default function BrowserPane({ tab, active, onRegister, onTitle, onSaved, onBackupFailure, onConvertPdf, onScreenshot, onRegion, onOpenTab, onAskAboutText, onStatus, webRefsVersion = 0, onWebRefsChanged }) {
  const viewRef = useRef(null)
  // Una scheda ripristinata dopo un riavvio si apre alla pagina in cui era.
  const initialUrl = useRef(tab.initialUrl || 'about:blank')
  const [address, setAddress] = useState('')
  const [loading, setLoading] = useState(false)
  const [history, setHistory] = useState({ back: false, forward: false })
  // Vista lettura: l'articolo estratto dalla pagina (null = pagina normale), con tema e dimensione del testo.
  const [reader, setReader] = useState(null)
  // Tema della vista lettura: segue quello dell'app (chiaro/scuro/sistema) finché non lo si cambia a mano con il pulsante, per questa scheda.
  const [readerDarkChoice, setReaderDarkChoice] = useState(null)
  const [, setThemeTick] = useState(0)
  const schemeRef = useRef(null)
  useEffect(() => {
    const refresh = () => { setThemeTick((value) => value + 1); schemeRef.current?.() }
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    query.addEventListener('change', refresh)
    const unsubscribe = subscribeAppearance(refresh)
    return () => { query.removeEventListener('change', refresh); unsubscribe() }
  }, [])
  const readerDark = readerDarkChoice ?? document.documentElement.dataset.theme !== 'light'
  const [readerSize, setReaderSize] = useState(18)
  const [readerBusy, setReaderBusy] = useState(false)
  // Barra degli indirizzi con proposte dalla cronologia: `query` è ciò che si è digitato; `highlight` la proposta scelta con le frecce (-1 = nessuna).
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [historyEntries, setHistoryEntries] = useState([])
  const [highlight, setHighlight] = useState(-1)
  const inputRef = useRef(null)
  const suggestions = useMemo(() => rankSuggestions(historyEntries, query), [historyEntries, query])
  const shownAddress = suggestOpen && suggestions[highlight] ? suggestions[highlight].url : address

  useEffect(() => {
    const view = viewRef.current
    let domReady = false
    const whenReady = () => (domReady ? Promise.resolve() : new Promise((resolve) => view.addEventListener('dom-ready', resolve, { once: true })))

    const syncHistory = () => {
      if (!domReady) return
      setHistory({ back: view.canGoBack(), forward: view.canGoForward() })
    }
    // La pagina dichiara lo stesso tema dell'app (chiaro/scuro), non quello del sistema: altrimenti con l'app chiara e il sistema scuro si leggerebbe testo bianco su bianco.
    const applyScheme = () => {
      if (!domReady) return
      window.electronAPI.setBrowserColorScheme?.({ contentsId: view.getWebContentsId(), dark: document.documentElement.dataset.theme !== 'light' }).catch(() => {})
    }
    schemeRef.current = applyScheme
    const onDomReady = () => { domReady = true; applyScheme() }
    // Cronologia del progetto: le pagine http(s) visitate (non i cambi interni di una stessa pagina); il titolo arriva dopo.
    // Le navigazioni comandate dall'assistente (controller qui sotto) vanno nella sua cronologia, a parte; il resto è dell'utente.
    let agentActive = 0
    let agentUntil = 0
    // Durante una navigazione dell'assistente il processo principale impedisce di arrivare alla rete locale o privata (anche per reindirizzamento o DNS);
    // se la scheda ci è comunque finita (script della pagina), viene svuotata e l'azione fallisce.
    const guard = (on) => window.electronAPI?.guardAgentBrowser?.({ contentsId: view.getWebContentsId(), on }).catch(() => {})
    const byAgent = async (action) => {
      agentActive += 1
      await whenReady()
      await guard(true)
      try {
        const result = await action()
        if (isPrivateUrl(view.getURL())) { view.loadURL('about:blank').catch(() => {}); throw new Error('Local and private-network addresses are not allowed') }
        return result
      } finally { await guard(false); agentActive -= 1; agentUntil = Date.now() + SETTLE_MS + 1000 }
    }
    const remember = (url, title) => { if (/^https?:/i.test(url)) window.electronAPI?.browserHistory?.add({ url, title, agent: agentActive > 0 || Date.now() < agentUntil }).catch(() => {}) }
    const onNavigate = (event) => { setAddress(event.url); syncHistory() }
    const onVisited = (event) => remember(event.url, view.getTitle())
    // Cambiando pagina si esce dalla vista lettura (non per i cambi interni di una stessa pagina).
    const onPageChange = () => setReader(null)
    const onTitleUpdated = (event) => { onTitle(tab.id, event.title); if (domReady) remember(view.getURL(), event.title) }
    const onStart = () => setLoading(true)
    const onStop = () => { setLoading(false); syncHistory() }

    view.addEventListener('dom-ready', onDomReady)
    view.addEventListener('did-navigate', onNavigate)
    view.addEventListener('did-navigate', onPageChange)
    view.addEventListener('did-navigate', onVisited)
    view.addEventListener('did-navigate-in-page', onNavigate)
    view.addEventListener('page-title-updated', onTitleUpdated)
    view.addEventListener('did-start-loading', onStart)
    view.addEventListener('did-stop-loading', onStop)

    // Attende la fine del caricamento (con un breve margine per gli script della pagina).
    const settle = (start) => new Promise((resolve) => {
      const done = () => { clearTimeout(timer); view.removeEventListener('did-stop-loading', done); view.removeEventListener('did-fail-load', done); resolve() }
      const timer = setTimeout(done, NAVIGATION_TIMEOUT_MS)
      view.addEventListener('did-stop-loading', done)
      view.addEventListener('did-fail-load', done)
      start()
    }).then(() => sleep(SETTLE_MS))

    onRegister(tab.id, {
      // Apertura chiesta dall'utente (per esempio "Cerca sul web" dal testo selezionato): non conta come navigazione dell'assistente nella cronologia.
      open: async (target) => { await whenReady(); view.loadURL(target).catch(() => {}) },
      navigate: (target) => byAgent(async () => {
        await whenReady()
        await settle(() => view.loadURL(target).catch(() => {}))
      }),
      back: () => byAgent(async () => { await whenReady(); if (!view.canGoBack()) throw new Error(t('There is no previous page')); await settle(() => view.goBack()) }),
      forward: () => byAgent(async () => { await whenReady(); if (!view.canGoForward()) throw new Error(t('There is no next page')); await settle(() => view.goForward()) }),
      reload: () => byAgent(async () => { await whenReady(); await settle(() => view.reload()) }),
      async evaluate(code) {
        await whenReady()
        return view.executeJavaScript(code)
      },
      async webContentsId() {
        await whenReady()
        return view.getWebContentsId()
      },
      // Indirizzo e titolo attuali della scheda (anche se l'utente ha navigato per conto suo).
      info() {
        if (!domReady) return { url: '', title: '' }
        return { url: view.getURL(), title: view.getTitle() }
      },
    })

    return () => {
      onRegister(tab.id, null)
      view.removeEventListener('dom-ready', onDomReady)
      view.removeEventListener('did-navigate', onNavigate)
      view.removeEventListener('did-navigate', onPageChange)
      view.removeEventListener('did-navigate', onVisited)
      view.removeEventListener('did-navigate-in-page', onNavigate)
      view.removeEventListener('page-title-updated', onTitleUpdated)
      view.removeEventListener('did-start-loading', onStart)
      view.removeEventListener('did-stop-loading', onStop)
    }
  }, [tab.id, onRegister, onTitle])

  function openSuggestions(nextQuery = '') {
    setQuery(nextQuery)
    setHighlight(-1)
    setSuggestOpen(true)
    window.electronAPI.browserHistory.list().then(setHistoryEntries).catch(() => setHistoryEntries([]))
  }

  function closeSuggestions() {
    setSuggestOpen(false)
    setHighlight(-1)
  }

  function openUrl(url) {
    closeSuggestions()
    setAddress(url)
    viewRef.current.loadURL(url).catch(() => {})
  }

  function submit(event) {
    event.preventDefault()
    const chosen = suggestOpen ? suggestions[highlight]?.url : null
    if (chosen) { openUrl(chosen); return }
    closeSuggestions()
    if (address.trim()) viewRef.current.loadURL(toAddress(address)).catch(() => {})
  }

  function onAddressKeyDown(event) {
    const count = suggestions.length
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!suggestOpen) { openSuggestions(); return }
      if (!count) return
      setHighlight((current) => (event.key === 'ArrowDown' ? (current + 1 >= count ? -1 : current + 1) : (current - 1 < -1 ? count - 1 : current - 1)))
    } else if (event.key === 'Escape' && suggestOpen) {
      event.preventDefault()
      closeSuggestions()
    }
  }

  async function removeFromHistory(url) {
    setHistoryEntries(await window.electronAPI.browserHistory.remove(url))
  }

  async function clearHistory() {
    setHistoryEntries(await window.electronAPI.browserHistory.clear())
  }

  async function toggleReader() {
    if (reader) { setReader(null); return }
    setReaderBusy(true)
    try {
      const { html, url } = await viewRef.current.executeJavaScript('({ html: document.documentElement.outerHTML, url: location.href })')
      const article = /^https?:/i.test(url) ? extractArticle(html, url) : null
      if (article) setReader(article)
      else onStatus?.(t('No article to show in reading view on this page'))
    } catch (error) {
      console.error(error)
      onStatus?.(t('Could not open the reading view'))
    } finally {
      setReaderBusy(false)
    }
  }

  async function saveReader() {
    try {
      const markdown = articleToMarkdown(reader, { sourceLabel: t('Source') })
      const saved = saveResult(await window.electronAPI.saveMarkdown({
        filePath: null, markdown, saveAs: true, defaultName: articleFileName(reader),
      }), onBackupFailure)
      if (saved) { onStatus?.(t('Saved as Markdown: {name}', { name: saved.split(/[\\/]/).pop() })); onSaved?.(saved) }
    } catch (error) {
      console.error(error)
      onStatus?.(t('Could not save the article'))
    }
  }

  // Stellina: la pagina è tra i riferimenti web del progetto (copia in Markdown in .ow/web, sempre consultabile dall'assistente)? Cliccandola si aggiunge o si toglie.
  const [savedPage, setSavedPage] = useState(null)
  const [starBusy, setStarBusy] = useState(false)
  const canSave = /^https?:/i.test(address)
  useEffect(() => {
    if (!canSave) { setSavedPage(null); return undefined }
    let cancelled = false
    window.electronAPI.webRefs.find(address).then((entry) => { if (!cancelled) setSavedPage(entry) }).catch(() => { if (!cancelled) setSavedPage(null) })
    return () => { cancelled = true }
  }, [address, canSave, webRefsVersion])

  async function toggleStar() {
    setStarBusy(true)
    try {
      if (savedPage) {
        await window.electronAPI.webRefs.remove(savedPage.id)
        setSavedPage(null)
        onStatus?.(t('Removed from the context'))
      } else {
        const entry = await saveFromController(window.electronAPI, { evaluate: (code) => viewRef.current.executeJavaScript(code) }, { source: 'user' })
        setSavedPage(entry)
        onStatus?.(t('Added to the context: {title}', { title: entry.title }))
      }
      onWebRefsChanged?.()
    } catch (error) {
      console.error(error)
      onStatus?.(error.message)
    } finally {
      setStarBusy(false)
    }
  }

  // Schermata della scheda (la parte visibile della pagina), salvata come PNG nella cartella screenshots del progetto.
  const [shotBusy, setShotBusy] = useState(false)
  async function saveScreenshot() {
    setShotBusy(true)
    try {
      const view = viewRef.current
      const saved = await window.electronAPI.saveBrowserScreenshot({ contentsId: view.getWebContentsId(), title: view.getTitle() })
      onStatus?.(t('Screenshot saved: {name}', { name: `screenshots/${saved.split(/[\\/]/).pop()}` }))
      onScreenshot?.(saved)
    } catch (error) {
      onStatus?.(error.message)
    } finally {
      setShotBusy(false)
    }
  }

  // "Riquadro": si traccia un rettangolo sulla pagina e solo quella parte va all'assistente, come immagine allegata alla chat.
  const [framing, setFraming] = useState(false)
  const [frame, setFrame] = useState(null) // { x0, y0, x1, y1 } in pixel dell'area della pagina
  const [frameBusy, setFrameBusy] = useState(false)
  const [frameSet, setFrameSet] = useState(false) // il rettangolo è tracciato: la barra offre cosa farne
  const [frameDone, setFrameDone] = useState('') // ultima azione riuscita (copia, salva), per la spunta
  const frameOverlay = useRef(null)
  // L'istantanea della pagina, scattata quando si apre il riquadro: la pagina può muoversi (un video, una diretta) mentre si traccia, e si ritaglia da qui, non da una nuova foto.
  const [snapshot, setSnapshot] = useState(null) // { src, width } (width = pixel dell'immagine)
  const closeFrame = () => { setFraming(false); setFrame(null); setFrameSet(false); setFrameDone(''); setSnapshot(null) }
  async function toggleFraming() {
    setFrame(null); setFrameSet(false); setFrameDone('')
    if (framing) { setFraming(false); setSnapshot(null); return }
    setFrameBusy(true)
    try {
      const shot = await window.electronAPI.captureWebview(viewRef.current.getWebContentsId())
      setSnapshot({ src: `data:${shot.mime || 'image/png'};base64,${shot.data}`, width: shot.width })
    } catch (error) {
      console.error(error)
      setSnapshot(null) // senza istantanea si lavora sulla pagina viva, come prima
    } finally {
      setFrameBusy(false)
    }
    setFraming(true)
  }
  // Il rettangolo (pixel dell'area) ritagliato dall'istantanea.
  function cropSnapshot(rect, area) {
    return new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => {
        const scale = image.naturalWidth / area.width
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(rect.width * scale))
        canvas.height = Math.max(1, Math.round(rect.height * scale))
        canvas.getContext('2d').drawImage(image, Math.round(rect.x * scale), Math.round(rect.y * scale), canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
        resolve({ mime: 'image/png', data: canvas.toDataURL('image/png').split(',')[1], width: canvas.width, height: canvas.height })
      }
      image.onerror = () => reject(new Error(t('The operation failed')))
      image.src = snapshot.src
    })
  }
  useEffect(() => { if (!active || reader) { setFraming(false); setFrame(null); setFrameSet(false); setSnapshot(null) } }, [active, reader])
  useEffect(() => {
    if (!framing) return undefined
    const onKey = (event) => { if (event.key === 'Escape') closeFrame() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [framing])
  const framePoint = (event) => {
    const box = frameOverlay.current.getBoundingClientRect()
    return { x: Math.min(Math.max(event.clientX - box.left, 0), box.width), y: Math.min(Math.max(event.clientY - box.top, 0), box.height) }
  }
  // Rilasciato il mouse il riquadro resta lì: si può ritracciare, oppure sceglierne l'uso dalla barra (copia, salva, invia all'assistente).
  function finishFrame(box) {
    const width = Math.abs(box.x1 - box.x0)
    const height = Math.abs(box.y1 - box.y0)
    if (width < 8 || height < 8) { setFrame(null); onStatus?.(t('The frame is too small: drag over the part of the page to send')); return }
    setFrame(box)
    setFrameSet(true)
  }
  async function attachFrame(kind) {
    const area = frameOverlay.current?.getBoundingClientRect()
    if (!frame || !area) return
    const rect = { x: Math.min(frame.x0, frame.x1), y: Math.min(frame.y0, frame.y1), width: Math.abs(frame.x1 - frame.x0), height: Math.abs(frame.y1 - frame.y0) }
    setFrameBusy(true)
    try {
      const view = viewRef.current
      const shot = snapshot ? await cropSnapshot(rect, area) : await window.electronAPI.captureWebview(view.getWebContentsId(), { rect, viewport: { width: area.width, height: area.height } })
      if (kind === 'send') {
        closeFrame()
        onRegion?.({ ...shot, title: view.getTitle() || view.getURL() })
        return
      }
      const payload = { data: shot.data, mime: shot.mime || 'image/png', label: 'frame' }
      const result = kind === 'copy' ? await window.electronAPI.copyImage(payload) : await window.electronAPI.saveImage(payload)
      if (result) {
        setFrameDone(kind)
        setTimeout(() => setFrameDone((value) => (value === kind ? '' : value)), 1500)
      }
    } catch (error) {
      console.error(error)
      onStatus?.(error.message || t('The operation failed'))
    } finally {
      setFrameBusy(false)
    }
  }
  // La barra sta sotto il rettangolo (sopra se non c'è posto), allineata al suo bordo destro.
  const frameBar = (() => {
    if (!frameSet || !frame) return null
    const area = frameOverlay.current?.getBoundingClientRect()
    const right = Math.max(frame.x0, frame.x1)
    const bottom = Math.max(frame.y0, frame.y1)
    const top = Math.min(frame.y0, frame.y1)
    const height = 40
    const y = area && bottom + 8 + height > area.height ? Math.max(4, top - 8 - height) : bottom + 8
    return { x: Math.max(8, right - 150), y }
  })()

  // Tasto destro nella pagina (e clic centrale sui link, gestito dal processo principale): il menu si compone qui, secondo ciò che sta sotto il cursore.
  const openMenu = useContext(ContextMenuContext)
  const menuProps = useRef({})
  menuProps.current = { openMenu, onOpenTab, onAskAboutText, onRegion, onStatus, onScreenshot, hidden: Boolean(tab.hidden) }
  useEffect(() => {
    const api = window.electronAPI
    if (!api?.onBrowserContextMenu) return undefined
    const mine = (contentsId) => { try { return viewRef.current?.getWebContentsId() === contentsId } catch { return false } }
    const offMenu = api.onBrowserContextMenu((info) => {
      if (!mine(info.contentsId)) return
      const view = viewRef.current
      const { openMenu: open, onOpenTab: openTab, onAskAboutText: askText, onRegion: askImage, onStatus: status, onScreenshot: refreshFiles } = menuProps.current
      const fail = (error) => status?.(error.message || t('The operation failed'))
      const act = (action) => api.browserContextAction({ contentsId: info.contentsId, action, x: info.x, y: info.y }).catch(fail)
      const web = (value) => /^https?:\/\//i.test(value || '')
      const title = view.getTitle() || view.getURL()
      const groups = []

      if (web(info.linkURL)) {
        groups.push([
          { label: t('Open link in a new tab'), onClick: () => openTab?.(info.linkURL, { background: false }) },
          { label: t('Open link in a new background tab'), onClick: () => openTab?.(info.linkURL, { background: true }) },
          { label: t('Copy link address'), onClick: () => navigator.clipboard.writeText(info.linkURL).catch(fail) },
          { label: t('Open in the system browser'), onClick: () => api.openLink(info.linkURL) },
        ])
      }
      if (info.mediaType === 'image' && (info.hasImageContents || info.srcURL)) {
        const image = []
        if (info.hasImageContents) image.push({ label: t('Copy image'), onClick: () => act('copyImage') })
        if (info.srcURL) {
          image.push(
            { label: t('Save image to the project'), onClick: () => api.saveBrowserImage({ contentsId: info.contentsId, url: info.srcURL }).then((saved) => { status?.(t('Image saved: {name}', { name: `images/${saved.split(/[\\/]/).pop()}` })); refreshFiles?.(saved) }).catch(fail) },
            { label: t('Ask the assistant about this image'), onClick: () => api.fetchBrowserImage({ contentsId: info.contentsId, url: info.srcURL }).then(async (shot) => ({ ...(shot.svg ? await rasterizeSvg(shot.svg) : shot), title })).then((shot) => askImage?.({ ...shot, title, label: t('Image from “{title}”', { title: title.replace(/\s+/g, ' ').slice(0, 40) }) })).catch(fail) },
          )
        }
        if (web(info.srcURL)) image.push({ label: t('Copy image address'), onClick: () => navigator.clipboard.writeText(info.srcURL).catch(fail) })
        groups.push(image)
      }
      const selected = info.selectionText.trim()
      if (info.isEditable) {
        groups.push([
          { label: t('Cut'), hint: `${modKey}X`, disabled: !info.flags?.canCut, onClick: () => act('cut') },
          { label: t('Copy'), hint: `${modKey}C`, disabled: !info.flags?.canCopy, onClick: () => act('copy') },
          { label: t('Paste'), hint: `${modKey}V`, disabled: !info.flags?.canPaste, onClick: () => act('paste') },
          { label: t('Select all'), hint: `${modKey}A`, onClick: () => act('selectAll') },
        ])
      } else if (selected) {
        groups.push([{ label: t('Copy'), hint: `${modKey}C`, onClick: () => act('copy') }])
      }
      if (selected) {
        const passage = { text: selected, title, filePath: null }
        groups.push([
          { label: t('Search the web for “{text}”', { text: selected.replace(/\s+/g, ' ').slice(0, 30) }), onClick: () => openTab?.(`https://duckduckgo.com/?q=${encodeURIComponent(selected.replace(/\s+/g, ' ').slice(0, 300))}`, { background: false }) },
          { label: t('Ask the assistant about the selection'), onClick: () => askText?.(passage, false) },
          { label: t('Ask the assistant in a new chat'), onClick: () => askText?.(passage, true) },
        ])
      }
      if (!groups.length || (!info.isEditable && !selected && !web(info.linkURL) && info.mediaType !== 'image')) {
        groups.push([
          { label: t('Back'), disabled: !view.canGoBack(), onClick: () => view.goBack() },
          { label: t('Forward'), disabled: !view.canGoForward(), onClick: () => view.goForward() },
          { label: t('Reload'), onClick: () => view.reload() },
        ], [{ label: t('Select all'), hint: `${modKey}A`, onClick: () => act('selectAll') }])
      }
      const box = view.getBoundingClientRect()
      const items = groups.flatMap((group, index) => (index ? [{ separator: true }, ...group] : group))
      // Il punto del clic nella finestra, se il processo principale lo ha dato; altrimenti la posizione della pagina più quella della sua cornice.
      const exact = Number.isFinite(info.windowX) && Number.isFinite(info.windowY)
      open({ x: exact ? info.windowX : box.left + info.x, y: exact ? info.windowY : box.top + info.y, items })
    })
    // La scheda nascosta dell'assistente non apre schede: le finestre che le sue pagine chiedono si scartano (la navigazione nascosta resta separata).
    const offOpen = api.onBrowserOpenTab?.(({ contentsId, url, background }) => { if (mine(contentsId) && !menuProps.current.hidden) menuProps.current.onOpenTab?.(url, { background }) })
    return () => { offMenu?.(); offOpen?.() }
  }, [])

  // Password salvate: la proposta di salvare quella appena usata in un modulo di accesso (arriva dal processo principale, senza la password) e il menu per compilare.
  const [offer, setOffer] = useState(null)
  useEffect(() => {
    if (tab.hidden) return undefined
    return window.electronAPI?.browserPasswords?.onOffer((info) => {
      let own = false
      try { own = viewRef.current?.getWebContentsId() === info.contentsId } catch { /* pagina non pronta */ }
      if (own) setOffer(info)
    })
  }, [tab.hidden])
  async function answerOffer(action) {
    const current = offer
    setOffer(null)
    if (!current) return
    try {
      const result = await window.electronAPI.browserPasswords.respond(current.offerId, action)
      if (result?.saved) onStatus?.(t('Password saved'))
    } catch (reason) { onStatus?.(reason.message) }
  }
  async function openPasswordMenu(event) {
    const box = event.currentTarget.getBoundingClientRect()
    const place = { x: box.left, y: box.bottom + 4 }
    let items
    try {
      const page = await window.electronAPI.browserPasswords.forPage(viewRef.current.getWebContentsId())
      if (!page.available) items = [{ label: t('Saving passwords is not available on this computer'), disabled: true }]
      else if (!page.origin) items = [{ label: t('Passwords can only be saved for secure (https) sites'), disabled: true }]
      else if (!page.entries.length) items = [{ label: t('No saved password for this site'), disabled: true }]
      else {
        items = page.entries.map((entry) => ({
          label: entry.username || t('(no username)'),
          onClick: async () => {
            try {
              const result = await window.electronAPI.browserPasswords.fill(viewRef.current.getWebContentsId(), entry.id)
              onStatus?.(result?.userOnly ? t('Username filled in: use the key again on the password step') : result?.filled ? t('Password filled in') : t('No password field found on this page'))
            } catch (reason) { onStatus?.(reason.message) }
          },
        }))
      }
    } catch (reason) { items = [{ label: reason.message, disabled: true }] }
    openMenu({ x: place.x, y: place.y, items })
  }
  const buttonClass = 'rounded p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-50 disabled:opacity-30 disabled:hover:bg-transparent'

  // Se non è la scheda attiva il <webview> resta renderizzato fuori schermo, così l'assistente può continuare a usarlo.
  // Una scheda nascosta di un agente (navigazione nascosta, scheda degli agenti MCP) sta invece dentro la finestra, trasparente, dietro tutto e inerte:
  // fuori schermo Chromium non la disegna, e le schermate (capturePage, DevTools) fallirebbero o non risponderebbero.
  const place = active
    ? 'flex min-h-0 flex-1 flex-col'
    : tab.hidden
      ? 'pointer-events-none fixed left-0 top-0 -z-10 flex h-[720px] w-[1100px] flex-col opacity-0'
      : 'pointer-events-none fixed left-[-12000px] top-0 flex h-[720px] w-[1100px] flex-col'
  // PDF locale mostrato nella scheda (file:///…pdf): percorso del file, per il pulsante «Converti in Markdown».
  const localPdf = /^file:\/\/\/[^?#]*\.pdf(?:#.*)?$/i.test(address) ? decodeURI(address.replace(/#.*$/, '').replace(/^file:\/\/\//i, '')) : null
  return (
    <div className={place} {...(!active && tab.hidden ? { inert: true, 'aria-hidden': 'true' } : {})}>
      <form className="relative flex items-center gap-1 border-b border-slate-800 bg-slate-950/40 p-2" onSubmit={submit}>
        <button type="button" aria-label={t('Back')} disabled={!history.back} className={buttonClass} onClick={() => viewRef.current.goBack()}><ArrowLeft size={16} /></button>
        <button type="button" aria-label={t('Forward')} disabled={!history.forward} className={buttonClass} onClick={() => viewRef.current.goForward()}><ArrowRight size={16} /></button>
        <button type="button" aria-label={t('Reload')} className={buttonClass} onClick={() => viewRef.current.reload()}>{loading ? <Loader2 size={16} className="animate-spin" /> : <RotateCw size={16} />}</button>
        <input
          ref={inputRef}
          value={shownAddress}
          aria-label={t('Address')}
          role="combobox"
          aria-expanded={suggestOpen}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          placeholder={t('Search or type an address')}
          className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-accent-400"
          onChange={(event) => { setAddress(event.target.value); if (suggestOpen) { setQuery(event.target.value); setHighlight(-1) } else openSuggestions(event.target.value) }}
          onFocus={(event) => { event.target.select(); openSuggestions() }}
          onBlur={closeSuggestions}
          onKeyDown={onAddressKeyDown}
        />
        <button type="button" aria-label={t('History')} title={t('History')} aria-expanded={suggestOpen} className={`${buttonClass} ${suggestOpen ? 'bg-slate-800 text-accent-400' : ''}`} onMouseDown={(event) => event.preventDefault()} onClick={() => { if (suggestOpen) { closeSuggestions(); inputRef.current?.blur() } else { inputRef.current?.focus() } }}><Clock size={16} /></button>
        {localPdf && onConvertPdf && <button type="button" aria-label={t('Convert to Markdown')} title={t('Convert to Markdown')} className={buttonClass} onClick={() => onConvertPdf(localPdf)}><FileText size={16} /></button>}
        <button type="button" aria-label={t('Open in the system browser')} title={t('Open in the system browser')} className={buttonClass} onClick={() => { const url = viewRef.current?.getURL?.(); if (/^https?:\/\//i.test(url || '')) window.electronAPI.openLink(url) }}><ExternalLink size={16} /></button>
        {/* Scheda isolata di un agente: le password salvate non si usano qui, al posto della chiave c'è il segno dell'isolamento. */}
        {tab.isolated
          ? <span role="img" aria-label={t('Isolated agent tab')} title={t('Isolated agent tab: it does not share cookies, sign-ins or saved passwords with your browser, and is emptied when OpenWriter closes.')} className="p-1.5 text-accent-400"><ShieldCheck size={16} /></span>
          : <button type="button" aria-label={t('Saved passwords')} title={t('Fill in a saved password')} className={buttonClass} onClick={openPasswordMenu}><KeyRound size={16} /></button>}
        <button type="button" aria-label={t('Save a screenshot')} title={t('Save a screenshot')} disabled={shotBusy || Boolean(reader)} className={buttonClass} onClick={saveScreenshot}>{shotBusy ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}</button>
        <button type="button" aria-label={t('Frame a region')} title={t('Frame a region')} aria-pressed={framing} disabled={frameBusy || Boolean(reader) || !onRegion} className={`${buttonClass} ${framing ? 'bg-slate-800 text-accent-400' : ''}`} onClick={toggleFraming}>{frameBusy ? <Loader2 size={16} className="animate-spin" /> : <Crop size={16} />}</button>
        <button type="button" aria-label={savedPage ? t('Remove from the context') : t('Add to the context')} title={savedPage ? t('Remove from the context') : t('Add to the context')} aria-pressed={Boolean(savedPage)} disabled={!canSave || starBusy} className={`${buttonClass} ${savedPage ? 'text-amber-400 hover:text-amber-300' : ''}`} onClick={toggleStar}>{starBusy ? <Loader2 size={16} className="animate-spin" /> : <Star size={16} className={savedPage ? 'fill-amber-400' : ''} />}</button>
        <button type="button" aria-label={reader ? t('Exit reading view') : t('Reading view')} title={reader ? t('Exit reading view') : t('Reading view')} aria-pressed={Boolean(reader)} disabled={readerBusy} className={`${buttonClass} ${reader ? 'bg-slate-800 text-accent-400' : ''}`} onClick={toggleReader}>{readerBusy ? <Loader2 size={16} className="animate-spin" /> : <BookOpen size={16} />}</button>
        {reader && (
          <>
            <button type="button" aria-label={t('Smaller text')} title={t('Smaller text')} disabled={readerSize <= 14} className={buttonClass} onClick={() => setReaderSize((value) => value - 2)}><Minus size={16} /></button>
            <button type="button" aria-label={t('Larger text')} title={t('Larger text')} disabled={readerSize >= 28} className={buttonClass} onClick={() => setReaderSize((value) => value + 2)}><Plus size={16} /></button>
            <button type="button" aria-label={t('Switch light/dark')} title={t('Switch light/dark')} className={buttonClass} onClick={() => setReaderDarkChoice(!readerDark)}>{readerDark ? <Sun size={16} /> : <Moon size={16} />}</button>
            <button type="button" aria-label={t('Save as Markdown')} title={t('Save as Markdown')} className={buttonClass} onClick={saveReader}><FileDown size={16} /></button>
          </>
        )}
        {suggestOpen && <Suggestions items={suggestions} highlight={highlight} hasQuery={Boolean(query.trim())} hasHistory={historyEntries.length > 0} onPick={openUrl} onRemove={removeFromHistory} onClear={clearHistory} />}
      </form>
      {offer && (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-200">
          <KeyRound size={15} className="shrink-0 text-accent-400" />
          <span className="min-w-0 flex-1 truncate">{offer.update ? t('Update the saved password for {user} on {site}?', { user: offer.username || t('(no username)'), site: offer.origin.replace(/^https?:\/\//, '') }) : t('Save the password for {user} on {site}?', { user: offer.username || t('(no username)'), site: offer.origin.replace(/^https?:\/\//, '') })}</span>
          <button type="button" className="rounded bg-accent-600 px-2.5 py-1 text-white transition hover:bg-accent-500" onClick={() => answerOffer('save')}>{offer.update ? t('Update') : t('Save')}</button>
          <button type="button" className="rounded px-2.5 py-1 text-slate-300 transition hover:bg-slate-800" onClick={() => answerOffer('dismiss')}>{t('Not now')}</button>
          <button type="button" className="rounded px-2.5 py-1 text-slate-400 transition hover:bg-slate-800" onClick={() => answerOffer('never')}>{t('Never for this site')}</button>
        </div>
      )}
      {reader && <iframe title={t('Reading view')} sandbox="" srcDoc={readerDocument(reader, { dark: readerDark, size: readerSize })} className="min-h-0 flex-1 border-0" />}
      <div className={`relative min-h-0 flex-1 ${reader ? 'hidden' : 'flex'}`}>
        {/* allowpopups: senza, Chromium blocca target="_blank" e window.open prima che arrivino al gestore del processo principale (main.cjs), che li apre come schede. */}
        {/* La partizione si sceglie alla creazione e non cambia: la scheda isolata di un agente usa la sessione in memoria (vedi webIsolation.js). */}
        <webview ref={viewRef} partition={tab.isolated ? AGENT_PARTITION : BROWSER_PARTITION} allowpopups="true" src={initialUrl.current} className="min-h-0 flex-1 bg-white" />
        {framing && (
          <div
            ref={frameOverlay}
            role="presentation"
            className="absolute inset-0 z-10 cursor-crosshair touch-none select-none bg-slate-950/20"
            onPointerDown={(event) => { if (frameBusy) return; event.currentTarget.setPointerCapture(event.pointerId); setFrameSet(false); setFrameDone(''); const point = framePoint(event); setFrame({ x0: point.x, y0: point.y, x1: point.x, y1: point.y }) }}
            onPointerMove={(event) => { if (frame && !frameSet) { const point = framePoint(event); setFrame({ ...frame, x1: point.x, y1: point.y }) } }}
            onPointerUp={(event) => { if (frame && !frameSet) { const point = framePoint(event); finishFrame({ ...frame, x1: point.x, y1: point.y }) } }}
          >
            {snapshot && <img src={snapshot.src} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none" />}
            {!frame && <span className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-md bg-slate-900/90 px-3 py-1.5 text-xs text-slate-200 shadow">{t('Drag to frame a region · Esc to cancel')}</span>}
            {frame && (
              <div
                className="pointer-events-none absolute border-2 border-accent-400"
                style={{ left: Math.min(frame.x0, frame.x1), top: Math.min(frame.y0, frame.y1), width: Math.abs(frame.x1 - frame.x0), height: Math.abs(frame.y1 - frame.y0), boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.45)' }}
              />
            )}
            {frameBar && (
              <div
                role="toolbar"
                aria-label={t('Region actions')}
                style={{ left: frameBar.x, top: frameBar.y }}
                className="absolute z-20 flex cursor-default items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-900 p-1 text-sm text-slate-200 shadow-xl"
                onPointerDown={(event) => event.stopPropagation()}
                onPointerUp={(event) => event.stopPropagation()}
              >
                <FloatingButton label={t('Attach to chat')} disabled={frameBusy} active onClick={() => attachFrame('send')}>{frameBusy ? <Loader2 size={15} className="animate-spin" /> : <Paperclip size={15} />}</FloatingButton>
                <FloatingDivider />
                <FloatingButton label={t('Copy the image')} disabled={frameBusy} onClick={() => attachFrame('copy')}>{frameDone === 'copy' ? <Check size={15} /> : <Copy size={15} />}</FloatingButton>
                <FloatingButton label={t('Save the image')} disabled={frameBusy} onClick={() => attachFrame('save')}>{frameDone === 'save' ? <Check size={15} /> : <Download size={15} />}</FloatingButton>
                <FloatingDivider />
                <FloatingButton label={t('Cancel')} danger onClick={closeFrame}><X size={15} /></FloatingButton>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
