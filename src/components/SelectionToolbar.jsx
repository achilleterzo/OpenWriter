import { useEffect, useRef, useState } from 'react'
import { getMarkRange } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { Anchor as AnchorIcon, Asterisk, Bold, Check, Code, ExternalLink, Image as ImageIcon, Italic, FileDown, Maximize2, Link as LinkIcon, MessageSquarePlus, MessageSquareText, Pencil, Search, Strikethrough, Trash2, Unlink, X } from 'lucide-react'
import FloatingToolbar, { FloatingButton, FloatingDivider } from './FloatingToolbar.jsx'
import { isInside, linkForDocument, resolveDocumentLink } from '../lib/imagePaths.js'
import { pathKey } from '../lib/pathCompare.js'
import { anchorIds, anchorRaw, isAnchorHtml } from '../lib/rawMarkdownExtensions.js'
import { selectedText } from '../lib/selectionText.js'
import { t } from '../i18n/index.js'
import { notify } from '../lib/toasts.js'

const SETTLE_MS = 350
const MAX_SUGGESTIONS = 8
const electronAPI = window.electronAPI

// Documenti del progetto che corrispondono a quanto digitato nel campo dell'indirizzo (tutte le parole, in qualunque punto del percorso).
// Niente suggerimenti per indirizzi veri e propri (schema, ancora, percorso già scritto a mano).
function matchDocuments(documents, query, project, documentPath) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length || /^([a-z][a-z0-9+.-]*:|#|\.{0,2}\/)/i.test(query.trim())) return []
  const root = project.replace(/\\/g, '/').replace(/\/$/, '')
  const current = pathKey(documentPath.replace(/\\/g, '/'))
  const scored = []
  for (const path of documents) {
    const normalized = path.replace(/\\/g, '/')
    if (pathKey(normalized) === current) continue
    const relative = normalized.slice(root.length + 1)
    const haystack = relative.toLowerCase()
    if (!words.every((word) => haystack.includes(word))) continue
    const name = relative.split('/').pop().toLowerCase()
    // Prima i nomi che iniziano con la prima parola, poi quelli che la contengono, poi il resto; a parità, i percorsi più corti.
    const rank = name.startsWith(words[0]) ? 0 : name.includes(words[0]) ? 1 : 2
    scored.push({ path, relative, rank })
  }
  return scored.sort((a, b) => a.rank - b.rank || a.relative.length - b.relative.length || a.relative.localeCompare(b.relative)).slice(0, MAX_SUGGESTIONS)
}
const fieldClass = 'h-7 min-w-0 rounded border border-slate-700 bg-slate-800 px-2 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-accent-400'

// Indirizzo scritto a mano: "esempio.it" diventa https://esempio.it; schemi (https:, mailto:), percorsi e ancore restano come sono.
function normalizeUrl(value) {
  const url = String(value || '').trim()
  if (!url) return ''
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || /^[/.#]/.test(url)) return url
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url)) return `mailto:${url}`
  if (/^[^\s/]+\.[^\s/]{2,}(\/.*)?$/.test(url)) return `https://${url}`
  return url
}

// La selezione è "ferma": il mouse è rilasciato e da un momento non cambia più (così la barra non salta mentre si trascina o si estende
// con la tastiera). Ogni cambio la fa sparire; riappare quando smette.
function useSettledSelection(editor) {
  const [settled, setSettled] = useState(true)

  useEffect(() => {
    if (!editor) return undefined
    let timer = null
    let pointerDown = false
    const settleSoon = (delay) => {
      clearTimeout(timer)
      timer = setTimeout(() => setSettled(true), delay)
    }
    const onSelection = () => {
      setSettled(false)
      if (!pointerDown) settleSoon(SETTLE_MS)
    }
    const onDown = () => { pointerDown = true; clearTimeout(timer); setSettled(false) }
    const onUp = () => {
      if (!pointerDown) return
      pointerDown = false
      settleSoon(80)
    }
    const dom = editor.view.dom
    editor.on('selectionUpdate', onSelection)
    dom.addEventListener('mousedown', onDown)
    window.addEventListener('mouseup', onUp)
    return () => {
      clearTimeout(timer)
      editor.off('selectionUpdate', onSelection)
      dom.removeEventListener('mousedown', onDown)
      window.removeEventListener('mouseup', onUp)
    }
  }, [editor])

  return settled
}

/**
 * Barra fluttuante della selezione: appare quando la selezione si ferma. Con del testo selezionato offre grassetto, corsivo, barrato e codice
 * e il collegamento; dentro un collegamento mostra dove punta (modifica, apri, togli). Ctrl+K, o il pulsante della barra del documento
 * (`request` cambia a ogni richiesta), apre la modifica del collegamento anche a cursore vuoto, per inserirne uno nuovo.
 * `onDiscuss(text, { newChat })`, se c'è (assistente attivo), aggiunge i pulsanti per discutere il testo selezionato con l'assistente,
 * in una chat nuova o in quella aperta.
 */
export default function SelectionToolbar({ editor, containerRef, request, documentPath, project, onOpenLink, onReplaceImage, onViewImage, onDiscuss }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => (current
      ? {
        link: current.isActive('link'),
        image: current.isActive('image'),
        href: current.getAttributes('link').href || '',
        imageHref: current.isActive('image') ? current.getAttributes('image').href || '' : '',
        // Ancora HTML selezionata: blocco (più nomi, uno per riga) o in linea (uno solo).
        anchor: current.state.selection.node?.type.name === 'htmlAnchor' ? { kind: 'block', ids: anchorIds(current.state.selection.node.attrs.raw) }
          : current.state.selection.node?.type.name === 'htmlInline' && isAnchorHtml(current.state.selection.node.attrs.html) ? { kind: 'inline', ids: anchorIds(current.state.selection.node.attrs.html) } : null,
        // Formula selezionata (nel testo) o con il cursore dentro (in blocco): si può esportare in SVG.
        math: current.state.selection.node?.type.name === 'mathInline' ? { display: false, source: current.state.selection.node.attrs.source }
          : current.state.selection.$from.parent.type.name === 'mathBlock' ? { display: true, source: current.state.selection.$from.parent.textContent } : null,
        empty: current.state.selection.empty,
        bold: current.isActive('bold'),
        italic: current.isActive('italic'),
        strike: current.isActive('strike'),
        code: current.isActive('code'),
      }
      : { link: false, image: false, anchor: null, math: null, href: '', imageHref: '', empty: true, bold: false, italic: false, strike: false, code: false }),
  })
  const settled = useSettledSelection(editor)
  // In modifica: { mode: 'link' | 'selection' | 'create', range, originalText, text, url } oppure, per un'immagine, { mode: 'image', range, alt, title } (descrizione) o { mode: 'imageLink', range, url } (collegamento).
  const [editing, setEditing] = useState(null)
  const urlRef = useRef(null)
  // Documenti del progetto da proporre mentre si scrive l'indirizzo (letti all'avvio della modifica di un collegamento) e voce evidenziata (-1 = nessuna).
  const [documents, setDocuments] = useState([])
  const [highlighted, setHighlighted] = useState(-1)
  const [menuDismissed, setMenuDismissed] = useState(false)
  const linkMode = editing && (editing.mode === 'link' || editing.mode === 'selection' || editing.mode === 'create')
  const suggestions = linkMode && !menuDismissed && project && documentPath && isInside(documentPath, project)
    ? matchDocuments(documents, editing.url, project, documentPath)
    : []

  useEffect(() => {
    if (!linkMode || !project || !documentPath) return undefined
    let cancelled = false
    electronAPI.listProjectDocuments?.().then((list) => { if (!cancelled) setDocuments(list || []) }).catch(() => {})
    return () => { cancelled = true }
  }, [linkMode, project, documentPath])

  function linkRange() {
    const { doc, selection, schema } = editor.state
    return getMarkRange(doc.resolve(selection.from), schema.marks.link) || { from: selection.from, to: selection.to }
  }

  function startEdit() {
    const { doc, selection } = editor.state
    if (editor.isActive('image')) {
      // Il collegamento di un'immagine si imposta come quello del testo (stesso pulsante, stessa scorciatoia); descrizione e titolo hanno la loro modifica.
      setEditing({ mode: 'imageLink', range: { from: selection.from, to: selection.to }, url: editor.getAttributes('image').href || '' })
    } else if (editor.isActive('link')) {
      const range = linkRange()
      const text = doc.textBetween(range.from, range.to)
      setEditing({ mode: 'link', range, originalText: text, text, url: editor.getAttributes('link').href || '' })
    } else if (!selection.empty) {
      setEditing({ mode: 'selection', range: { from: selection.from, to: selection.to }, originalText: '', text: doc.textBetween(selection.from, selection.to), url: '' })
    } else {
      setEditing({ mode: 'create', range: { from: selection.from, to: selection.to }, originalText: '', text: '', url: '' })
    }
  }

  function startAnchor() {
    const { selection } = editor.state
    setEditing({ mode: 'anchor', range: { from: selection.from, to: selection.to }, kind: state.anchor.kind, text: state.anchor.ids.join(' ') })
  }

  function startImageDetails() {
    const { selection } = editor.state
    const attributes = editor.getAttributes('image')
    setEditing({ mode: 'image', range: { from: selection.from, to: selection.to }, alt: attributes.alt || '', title: attributes.title || '' })
  }

  // Richiesta dall'esterno (Ctrl+K o pulsante della barra): la richiesta iniziale (0) non fa nulla.
  useEffect(() => {
    if (request) startEdit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request])

  // Spostando la selezione altrove, la modifica in corso si annulla.
  useEffect(() => {
    if (!editing) return undefined
    const cancelIfMoved = () => {
      const { from, to } = editor.state.selection
      if (from < editing.range.from || to > editing.range.to) setEditing(null)
    }
    editor.on('selectionUpdate', cancelIfMoved)
    return () => editor.off('selectionUpdate', cancelIfMoved)
  }, [editor, editing])

  useEffect(() => {
    if (editing) urlRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- si porta il fuoco sul campo solo se cambia la modalità o l'inizio, non a ogni modifica di `editing`
  }, [editing?.mode, editing?.range.from])

  // In modifica la barra resta; altrimenti compare solo a selezione ferma.
  const open = Boolean(editing) || (settled && (state.link || state.math || !state.empty))

  function finish() {
    setEditing(null)
    editor.commands.focus()
  }

  function apply(override) {
    const edit = override || editing
    // Il percorso scelto da un suggerimento è già completo: normalizzarlo trasformerebbe "capitolo.md" in https://capitolo.md.
    const url = edit.verbatim ? edit.url : normalizeUrl(edit.url)
    const chain = editor.chain().focus()
    if (edit.mode === 'anchor') {
      // Nomi separati da spazi; senza virgolette né simboli che romperebbero il tag. Vuoto = si toglie l'ancora.
      const ids = [...new Set(edit.text.split(/\s+/).map((id) => id.replace(/["'<>&#]/g, '')).filter(Boolean))]
      const selected = chain.setNodeSelection(edit.range.from)
      if (!ids.length) selected.deleteSelection().run()
      else if (edit.kind === 'block') selected.updateAttributes('htmlAnchor', { raw: anchorRaw(ids) }).run()
      else selected.updateAttributes('htmlInline', { html: anchorRaw(ids.slice(0, 1)) }).run()
    } else if (edit.mode === 'image') {
      // Testo alternativo (per chi non vede l'immagine) e titolo (suggerimento al passaggio del mouse): finiscono nel Markdown come ![alt](src "titolo").
      // Nel Markdown il testo alternativo sta tra [ ] e il titolo tra virgolette, su una riga: si ripuliscono i caratteri che romperebbero la sintassi.
      const alt = edit.alt.replace(/\s+/g, ' ').replace(/\[/g, '(').replace(/\]/g, ')').trim()
      const title = edit.title.replace(/\s+/g, ' ').replace(/"/g, "'").trim()
      chain.setNodeSelection(edit.range.from).updateAttributes('image', { alt, title: title || null }).run()
    } else if (edit.mode === 'imageLink') {
      // Indirizzo a cui porta l'immagine (vuoto = nessun collegamento): nel Markdown diventa [![alt](src)](indirizzo).
      const current = editor.getAttributes('image')
      chain.setNodeSelection(edit.range.from).updateAttributes('image', { href: url || null, linkTitle: url ? current.linkTitle || null : null }).run()
    } else if (edit.mode === 'link') {
      const text = edit.text.trim()
      if (!url) chain.setTextSelection(edit.range).unsetLink().run()
      else if (text && edit.text !== edit.originalText) chain.insertContentAt(edit.range, { type: 'text', text: edit.text, marks: [{ type: 'link', attrs: { href: url } }] }).run()
      else chain.setTextSelection(edit.range).setLink({ href: url }).run()
    } else if (edit.mode === 'selection') {
      if (url) chain.setTextSelection(edit.range).setLink({ href: url }).run()
    } else if (url) {
      chain.insertContent({ type: 'text', text: edit.text.trim() || url, marks: [{ type: 'link', attrs: { href: url } }] }).run()
    }
    setEditing(null)
  }

  function removeLink() {
    editor.chain().focus().setTextSelection(linkRange()).unsetLink().run()
  }

  function removeImageLink() {
    editor.chain().focus().updateAttributes('image', { href: null, linkTitle: null }).run()
  }

  // Scelto un documento: il collegamento è quello relativo alla cartella del documento corrente; se manca il testo si usa il nome del file.
  function pickSuggestion(suggestion) {
    const url = linkForDocument(suggestion.path, documentPath)
    const stem = suggestion.relative.split('/').pop().replace(/\.[^.]*$/, '')
    apply({ ...editing, verbatim: true, url, text: editing.text.trim() ? editing.text : stem })
  }

  function onUrlChange(event) {
    setEditing({ ...editing, url: event.target.value })
    setHighlighted(-1)
    setMenuDismissed(false)
  }

  function onUrlKeyDown(event) {
    if (suggestions.length) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const step = event.key === 'ArrowDown' ? 1 : -1
        setHighlighted(highlighted < 0 ? (step > 0 ? 0 : suggestions.length - 1) : (highlighted + step + suggestions.length) % suggestions.length)
        return
      }
      if (event.key === 'Enter' && highlighted >= 0) { event.preventDefault(); pickSuggestion(suggestions[highlighted]); return }
      // Il primo Esc chiude solo l'elenco; il secondo annulla la modifica.
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setMenuDismissed(true); return }
    }
    onKeyDown(event)
  }

  function onKeyDown(event) {
    if (event.key === 'Enter') { event.preventDefault(); apply() }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish() }
  }

  let content
  // L'immagine selezionata si guarda in un visualizzatore con zoom: l'indirizzo è quello già caricabile nel DOM (file, incorporata o remota).
  async function exportFormula(math) {
    try {
      if (await electronAPI.exportFormulaSvg({ source: math.source, display: math.display, documentPath })) notify('success', t('Formula exported as SVG'))
    } catch (error) {
      notify('error', t('The formula could not be exported'), { detail: String(error?.message || error).replace(/^Error invoking remote method '[^']*': (Error: )?/, '') })
    }
  }

  function viewImage() {
    const dom = editor.view.nodeDOM(editor.state.selection.from)
    const image = dom?.tagName === 'IMG' ? dom : dom?.querySelector?.('img')
    if (image) onViewImage({ src: image.dataset.realSrc || image.currentSrc || image.src, alt: editor.getAttributes('image').alt || '' })
  }

  if (editing?.mode === 'anchor') {
    content = (
      <>
        <AnchorIcon size={14} className="mx-1 shrink-0 text-accent-400" />
        <input
          ref={urlRef}
          value={editing.text}
          aria-label={t('Anchor name')}
          placeholder={editing.kind === 'block' ? t('Anchor names, separated by spaces') : t('Anchor name')}
          className={`${fieldClass} w-64`}
          onChange={(event) => setEditing({ ...editing, text: event.target.value })}
          onKeyDown={onKeyDown}
        />
        <FloatingButton label={t('Apply')} onClick={apply}><Check size={15} /></FloatingButton>
        <FloatingButton label={t('Cancel')} onClick={finish}><X size={15} /></FloatingButton>
      </>
    )
  } else if (editing?.mode === 'image') {
    // Testo alternativo in un'area di testo (di solito è una frase intera), poi il titolo su una riga. Invio applica; la barra si allarga in altezza.
    const onAltKeyDown = (event) => {
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); apply() } else onKeyDown(event)
    }
    content = (
      <div className="grid w-80 gap-1.5 p-0.5">
        <textarea
          ref={urlRef}
          value={editing.alt}
          rows={4}
          aria-label={t('Alternative text')}
          placeholder={t('Alternative text: describe the image for those who cannot see it')}
          className="w-full resize-none rounded border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs leading-5 text-slate-100 outline-none placeholder:text-slate-500 focus:border-accent-400"
          onChange={(event) => setEditing({ ...editing, alt: event.target.value })}
          onKeyDown={onAltKeyDown}
        />
        <div className="flex items-center gap-1">
          <input
            value={editing.title}
            aria-label={t('Title (tooltip)')}
            placeholder={t('Title (tooltip)')}
            className={`${fieldClass} flex-1`}
            onChange={(event) => setEditing({ ...editing, title: event.target.value })}
            onKeyDown={onKeyDown}
          />
          <FloatingButton label={t('Apply')} onClick={apply}><Check size={15} /></FloatingButton>
          <FloatingButton label={t('Cancel')} onClick={finish}><X size={15} /></FloatingButton>
        </div>
      </div>
    )
  } else if (editing) {
    content = (
      <>
        {editing.mode !== 'selection' && editing.mode !== 'imageLink' && (
          <input
            value={editing.text}
            aria-label={t('Link text')}
            placeholder={t('Link text')}
            className={`${fieldClass} w-36`}
            onChange={(event) => setEditing({ ...editing, text: event.target.value })}
            onKeyDown={onKeyDown}
          />
        )}
        <div className="relative">
          <input
            ref={urlRef}
            value={editing.url}
            aria-label={t('Link address')}
            placeholder={t('Link address')}
            className={`${fieldClass} w-56`}
            onChange={onUrlChange}
            onKeyDown={onUrlKeyDown}
          />
          {suggestions.length > 0 && (
            <ul role="listbox" aria-label={t('Project documents')} className="absolute left-0 top-full z-30 mt-1.5 max-h-64 w-72 overflow-auto rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-xl">
              {suggestions.map((suggestion, index) => (
                <li key={suggestion.path} role="option" aria-selected={index === highlighted}>
                  <button
                    type="button"
                    title={suggestion.relative}
                    className={`block w-full truncate rounded px-2 py-1 text-left text-xs ${index === highlighted ? 'bg-accent-500/20 text-accent-300' : 'text-slate-300 hover:bg-slate-700 hover:text-slate-50'}`}
                    onMouseEnter={() => setHighlighted(index)}
                    onClick={() => pickSuggestion(suggestion)}
                  >
                    {suggestion.relative}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <FloatingButton label={t('Apply')} onClick={apply}><Check size={15} /></FloatingButton>
        <FloatingButton label={t('Cancel')} onClick={finish}><X size={15} /></FloatingButton>
      </>
    )
  } else if (state.anchor) {
    // Un'ancora selezionata: è un bersaglio per i link (`#nome`), non testo; si rinomina o si toglie.
    content = (
      <>
        <AnchorIcon size={14} className="mx-1 shrink-0 text-accent-400" />
        <span className="max-w-64 truncate px-1 text-xs text-slate-300" title={state.anchor.ids.map((id) => `#${id}`).join(' ')}>{state.anchor.ids.map((id) => `#${id}`).join(' ')}</span>
        <FloatingButton label={t('Edit anchor')} onClick={startAnchor}><Pencil size={14} /></FloatingButton>
        <FloatingButton label={t('Remove anchor')} danger onClick={() => editor.chain().focus().deleteSelection().run()}><Trash2 size={14} /></FloatingButton>
      </>
    )
  } else if (state.math) {
    // Una formula: l'unico strumento è l'esportazione in SVG.
    content = (
      <FloatingButton label={t('Export formula as SVG')} onClick={() => exportFormula(state.math)}><FileDown size={14} /></FloatingButton>
    )
  } else if (state.image) {
    // Un'immagine selezionata: gli strumenti del testo non servono; si può sceglierne un'altra o toglierla.
    content = (
      <>
        {onViewImage && <FloatingButton label={t('View image')} onClick={() => viewImage()}><Maximize2 size={14} /></FloatingButton>}
        <FloatingButton label={t('Edit description and title')} onClick={startImageDetails}><Pencil size={14} /></FloatingButton>
        <FloatingDivider />
        {state.imageHref
          ? (
            <>
              <span className="flex max-w-52 items-center gap-1.5 truncate px-1.5 text-xs text-slate-300" title={state.imageHref}><LinkIcon size={13} className="shrink-0 text-accent-400" /><span className="truncate">{state.imageHref}</span></span>
              <FloatingButton label={t('Edit link')} onClick={startEdit}><Pencil size={14} /></FloatingButton>
              <FloatingButton label={t('Open link')} onClick={() => onOpenLink?.(resolveDocumentLink(state.imageHref, documentPath))}><ExternalLink size={14} /></FloatingButton>
              <FloatingButton label={t('Remove link')} danger onClick={removeImageLink}><Unlink size={14} /></FloatingButton>
            </>
          )
          : <FloatingButton label={t('Add link (Ctrl+K)')} onClick={startEdit}><LinkIcon size={14} /></FloatingButton>}
        <FloatingDivider />
        <FloatingButton label={t('Choose another image…')} onClick={onReplaceImage}><ImageIcon size={14} /></FloatingButton>
        <FloatingButton label={t('Remove image')} danger onClick={() => editor.chain().focus().deleteSelection().run()}><Trash2 size={14} /></FloatingButton>
      </>
    )
  } else {
    const formatting = !state.empty && (
      <>
        <FloatingButton label={t('Bold')} active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={14} /></FloatingButton>
        <FloatingButton label={t('Italic')} active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={14} /></FloatingButton>
        <FloatingButton label={t('Strikethrough')} active={state.strike} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough size={14} /></FloatingButton>
        <FloatingButton label={t('Inline code')} active={state.code} onClick={() => editor.chain().focus().toggleCode().run()}><Code size={14} /></FloatingButton>
        <FloatingButton label={t('Insert footnote')} onClick={() => editor.chain().focus().insertFootnote().run()}><Asterisk size={14} /></FloatingButton>
        <FloatingDivider />
      </>
    )
    const link = state.link
      ? (
        <>
          <span className="flex max-w-52 items-center gap-1.5 truncate px-1.5 text-xs text-slate-300" title={state.href}><LinkIcon size={13} className="shrink-0 text-accent-400" /><span className="truncate">{state.href}</span></span>
          <FloatingButton label={t('Edit link')} onClick={startEdit}><Pencil size={14} /></FloatingButton>
          <FloatingButton label={t('Open link')} onClick={() => onOpenLink?.(resolveDocumentLink(state.href, documentPath))}><ExternalLink size={14} /></FloatingButton>
          <FloatingButton label={t('Remove link')} danger onClick={removeLink}><Unlink size={14} /></FloatingButton>
        </>
      )
      : <FloatingButton label={t('Add link (Ctrl+K)')} onClick={startEdit}><LinkIcon size={14} /></FloatingButton>
    // Cerca sul web il testo selezionato: nel browser di OpenWriter, dove poi anche l'assistente può leggere la pagina e agire (vedi App.openLink).
    const searchWeb = () => {
      const query = selectedText(editor).trim().replace(/\s+/g, ' ').slice(0, 300)
      if (query) onOpenLink?.({ kind: 'search', query })
    }
    const discuss = (newChat) => {
      const text = selectedText(editor).trim()
      if (text) onDiscuss(text, { newChat })
    }
    // Ultimo blocco: la ricerca sul web, poi gli strumenti dell'assistente.
    const ai = !state.empty && (onOpenLink || onDiscuss) && (
      <>
        <FloatingDivider />
        {onOpenLink && <FloatingButton label={t('Search the web')} onClick={searchWeb}><Search size={14} /></FloatingButton>}
        {onDiscuss && (
          <>
        <FloatingButton label={t('Discuss with AI in a new chat')} onClick={() => discuss(true)}><MessageSquarePlus size={14} /></FloatingButton>
        <FloatingButton label={t('Discuss with AI in the current chat')} onClick={() => discuss(false)}><MessageSquareText size={14} /></FloatingButton>
          </>
        )}
      </>
    )
    content = <>{formatting}{link}{ai}</>
  }

  return <FloatingToolbar editor={editor} containerRef={containerRef} open={open} label={t('Selection')}>{content}</FloatingToolbar>
}
