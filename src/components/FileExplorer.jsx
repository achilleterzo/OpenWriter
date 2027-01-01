import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AlertCircle, ChevronDown, ChevronRight, FileCode, FilePlus, FileText, Folder, FolderInput, FolderOpen, FolderPlus, FolderRoot, Library, Link2, Lock, NotebookPen, Pin, RefreshCw, Settings, X } from 'lucide-react'
import PanelResizer from './PanelResizer.jsx'
import FileIcon from './FileIcon.jsx'

import { ContextMenuContext } from './ContextMenu.jsx'
import ProjectIcon, { ProjectAvatar } from './ProjectIcon.jsx'
import { isImageFile } from '../lib/imagePaths.js'
import ProjectSettings from './ProjectSettings.jsx'
import { t } from '../i18n/index.js'
import { isInsidePath, samePath } from '../lib/pathCompare.js'
import { FOLDER_MARKS } from '../lib/folderMarks.js'
import { droppedFiles } from '../lib/droppedFiles.js'

const electronAPI = window.electronAPI
const revealLabel = /Win/.test(navigator.platform) ? t('Show in File Explorer') : /Mac/.test(navigator.platform) ? t('Reveal in Finder') : t('Show in file manager')
// Contenuto di un file trascinato come base64 (a pezzi: String.fromCharCode non regge array enormi).
async function fileToBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary)
}

const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files')
const parentOf = (target) => target.replace(/[\\/][^\\/]*$/, '')
// L'area libera dell'albero: il punto cliccato non è una riga, un campo, un pulsante o una riga delle sezioni dei riferimenti e dei collegamenti.
// Riquadro dei riferimenti (pixel): una riga, il massimo predefinito (cinque righe), intestazione e margini, dove si ricorda la scelta.
const REFERENCE_ROW = 28
const REFERENCES_HEIGHT = 5 * REFERENCE_ROW
const REFERENCES_CHROME = 34
const REFERENCES_HEIGHT_KEY = 'openwriter.referencesHeight'
const isEmptyArea = (event) => !event.target.closest?.('input, textarea, select, button, a, [data-tree-path], [data-tree-row], [data-aside-row]')
// Il percorso sta dentro la cartella del progetto (maiuscole e separatori come in pathCompare.js).
const isInsideProject = (target, project) => isInsidePath(target.replace(/\/+$/, ''), project.replace(/\/+$/, ''))

// Le icone dei segni, a destra del nome.
// Il colore di una cartella segnata: quello del primo tipo, nell'ordine dell'elenco (l'esclusione, ultima, conta solo se è l'unico segno).
const markColor = (marks) => FOLDER_MARKS.find((mark) => marks?.includes(mark.id))?.color || ''

// La cartella aperta e piena: riempire l'icona di lucide ne farebbe una macchia, quindi il fondo è tenue e il lembo davanti pieno (stessa griglia).
function FilledFolderOpen({ className }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4 20a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2H9.24a2 2 0 0 0-1.74 1.1L4 20z" fillOpacity="0.4" />
      <path d="M9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4l3.5-8.9a2 2 0 0 1 1.74-1.1z" />
    </svg>
  )
}

// Una cartella segnata è piena del suo colore, chiusa o aperta; le altre restano col solo contorno nel colore d'accento (`Plain` è la loro icona).
function TreeFolder({ marks, open = false, Plain = open ? FolderOpen : Folder }) {
  const color = markColor(marks)
  if (!color) return <Plain size={14} className="shrink-0 text-accent-400" />
  return open ? <FilledFolderOpen className={`shrink-0 ${color}`} /> : <Folder size={14} className={`shrink-0 ${color}`} fill="currentColor" />
}

function MarkIcons({ marks }) {
  if (!marks?.length) return null
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1">
      {FOLDER_MARKS.filter((mark) => marks.includes(mark.id)).map(({ id, label, Icon, color }) => <span key={id} title={label} className={color}><Icon size={12} aria-label={label} /></span>)}
    </span>
  )
}

// «Nuova cartella» e «Nuovo documento» accanto al nome della cartella, solo al passaggio del puntatore. La riga è un pulsante: dentro
// non possono starcene altri, quindi sono span (dalla tastiera le stesse azioni sono nel menu contestuale).
function FolderActions({ path, name, menu }) {
  const actions = [
    { type: 'directory', label: t('New folder in {folder}', { folder: name }), Icon: FolderPlus },
    { type: 'file', label: t('New document in {folder}', { folder: name }), Icon: FilePlus },
  ]
  return (
    <span className="hidden shrink-0 items-center gap-1.5 group-hover:flex">
      {actions.map(({ type, label, Icon }) => (
        <span key={type} role="button" tabIndex={-1} aria-label={label} title={label} className="flex text-slate-500 transition hover:text-accent-400" onClick={(event) => { event.stopPropagation(); menu.startCreate(path, type) }}>
          <Icon size={14} />
        </span>
      ))}
    </span>
  )
}

// Campo di rinomina in linea: Invio conferma, Esc annulla, la perdita del focus conferma. Seleziona il nome senza estensione.
function RenameInput({ entry, onCommit, onCancel }) {
  const inputRef = useRef(null)
  const finished = useRef(false)

  useEffect(() => {
    const input = inputRef.current
    input.focus()
    const dot = entry.isDirectory ? -1 : entry.name.lastIndexOf('.')
    input.setSelectionRange(0, dot > 0 ? dot : entry.name.length)
  }, [entry])

  const finish = (commit, keepFocus = false) => {
    if (finished.current) return
    finished.current = true
    if (commit) onCommit(entry, inputRef.current.value, { keepFocus })
    else onCancel(entry, { keepFocus })
  }

  return (
    <input
      ref={inputRef}
      defaultValue={entry.name}
      aria-label={t('New name')}
      className="min-w-0 flex-1 rounded border border-accent-400 bg-slate-800 px-1.5 py-0.5 text-sm text-slate-50 outline-none"
      onClick={(event) => event.stopPropagation()}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); finish(true, true) }
        if (event.key === 'Escape') { event.preventDefault(); finish(false, true) }
      }}
    />
  )
}

// Riga di creazione in linea: compare nell'albero, dentro la cartella in cui si sta creando, al posto in cui comparirà il nuovo elemento.
// Invio conferma, Esc annulla; perdendo il focus (clic altrove) si annulla, salvo che sia la finestra a perderlo.
function CreateRow({ depth, menu }) {
  const ref = useRef(null)
  const directory = menu.creating.type === 'directory'
  const text = menu.creating.type === 'text'
  const label = directory ? t('Folder name') : text ? t('Text file name') : t('Document name')

  useEffect(() => {
    ref.current?.focus()
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [])

  return (
    <div style={{ paddingLeft: 8 + depth * 14 }} className="flex items-center gap-1.5 py-0.5 pr-2">
      <span className="w-3.5 shrink-0" />
      {directory ? <Folder size={14} className="shrink-0 text-accent-400" /> : text ? <FileCode size={14} className="shrink-0 text-accent-400" /> : <FileText size={14} className="shrink-0 text-accent-400" />}
      <input
        ref={ref}
        value={menu.newName}
        maxLength={120}
        aria-label={label}
        placeholder={label}
        className="min-w-0 flex-1 rounded border border-accent-400 bg-slate-800 px-1.5 py-0.5 text-sm text-slate-100 outline-none placeholder:text-slate-500"
        onChange={(event) => menu.setNewName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); menu.commitCreate() }
          if (event.key === 'Escape') { event.preventDefault(); menu.cancelCreate() }
        }}
        onBlur={() => { if (document.hasFocus()) menu.cancelCreate() }}
      />
    </div>
  )
}

// Frecce nell'albero (come in un file manager): su/giù tra le righe visibili, Home/Fine agli estremi; destra apre una cartella (o scende nel suo contenuto),
// sinistra la chiude (o torna alla cartella che contiene la riga). Invio apre il file: è già il clic del pulsante.
function navigateTree(event, onMoved) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const row = event.target.closest?.('[data-tree-row]')
  // Il campo di testo di rinomina o creazione tiene le sue frecce.
  if (!row || event.target !== row) return
  const rows = [...event.currentTarget.querySelectorAll('[data-tree-row]')]
  const index = rows.indexOf(row)
  const go = (target) => { if (target) { event.preventDefault(); target.focus(); target.scrollIntoView({ block: 'nearest' }); onMoved?.(target) } }
  const isFolder = row.dataset.treeRow === 'directory'
  const expanded = row.getAttribute('aria-expanded') === 'true'
  if (event.key === 'ArrowDown') go(rows[index + 1])
  else if (event.key === 'ArrowUp') go(rows[index - 1])
  else if (event.key === 'Home') go(rows[0])
  else if (event.key === 'End') go(rows[rows.length - 1])
  else if (event.key === 'ArrowRight' && isFolder) {
    event.preventDefault()
    if (!expanded) row.click()
    else if (Number(rows[index + 1]?.dataset.depth) > Number(row.dataset.depth)) go(rows[index + 1])
  } else if (event.key === 'ArrowLeft') {
    if (isFolder && expanded) { event.preventDefault(); row.click() } else {
      const depth = Number(row.dataset.depth)
      go(rows.slice(0, index).reverse().find((candidate) => Number(candidate.dataset.depth) < depth))
    }
  }
}

function TreeNode({ entry, depth, activePath, refreshToken, expandedPaths, onToggle, onOpenFile, drop, menu }) {
  const expanded = expandedPaths.has(entry.path)
  const [children, setChildren] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setChildren(await electronAPI.listDirectory(entry.path))
      setError('')
    } catch (reason) {
      setError(reason.message)
    }
  }, [entry.path])

  useEffect(() => {
    // Solo le cartelle si leggono: un file Markdown "espanso" mostra il suo originale, che è già in `entry.originals`.
    if (expanded && entry.isDirectory) load()
  }, [expanded, refreshToken, load, entry.isDirectory])

  const indent = { paddingLeft: 8 + depth * 14 }
  const rowClass = 'flex w-full items-center gap-1.5 py-1 pr-2 text-left text-sm outline-none transition hover:bg-slate-800/70 focus-visible:bg-slate-800 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent-400'

  if (!entry.isDirectory) {
    const active = entry.path === activePath
    const hasOriginals = Boolean(entry.originals?.length)
    return (
      <div>
        <button
          type="button"
          data-tree-row="file"
          data-tree-path={entry.path}
          data-depth={depth}
          style={indent}
          title={entry.openable === false ? `${entry.path} · ${t('Cannot be viewed here')}` : entry.path}
          draggable={menu.renaming !== entry.path}
          onDragStart={(event) => drop.start(event, entry)}
          onDragEnd={drop.end}
          onDragOver={(event) => drop.over(event, parentOf(entry.path))}
          onDrop={(event) => drop.drop(event, parentOf(entry.path))}
          className={`${rowClass} ${entry.excluded ? 'opacity-50' : ''} ${menu.isSelected(entry.path) ? 'bg-accent-500/25 text-slate-50' : active ? 'bg-slate-800 text-slate-50' : 'text-slate-400'}`}
          onClick={(event) => { if (menu.pick(event, entry)) return; menu.select(parentOf(entry.path)); if (entry.openable !== false) onOpenFile(entry.path, { preview: true }) }}
          onDoubleClick={() => { if (entry.openable !== false) onOpenFile(entry.path, { permanent: true }) }}
          onContextMenu={(event) => menu.open(event, entry)}
          onKeyDown={(event) => menu.key(event, entry)}
        >
          {hasOriginals
            ? (
              <span
                role="button"
                tabIndex={-1}
                aria-label={expanded ? t('Hide the original') : t('Show the original')}
                aria-expanded={expanded}
                title={expanded ? t('Hide the original') : t('Show the original')}
                className="shrink-0 rounded hover:bg-slate-700"
                onClick={(event) => { event.stopPropagation(); onToggle(entry.path) }}
              >
                {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </span>
            )
            : <span className="w-3.5 shrink-0" />}
          <FileIcon path={entry.name} />
          {menu.renaming === entry.path ? <RenameInput entry={entry} onCommit={menu.commitRename} onCancel={menu.cancelRename} /> : <span className="truncate">{entry.name}</span>}
          {/* A destra: il lucchetto per i documenti che si aprono solo in lettura (DOCX e PDF), il punto esclamativo per i file che OpenWriter non può aprire. */}
          {entry.openable === false && <AlertCircle size={12} className="ml-auto shrink-0 text-amber-500/80" aria-label={t('Cannot be viewed here')} />}
          {entry.openable !== false && /\.(docx|pdf)$/i.test(entry.name) && <Lock size={11} className="ml-auto shrink-0 text-slate-600" aria-label={t('Original, read-only')} />}
        </button>
        {hasOriginals && expanded && entry.originals.map((original) => (
          <button
            key={original.path}
            type="button"
            data-tree-row="file"
            data-tree-path={original.path}
            data-depth={depth + 1}
            style={{ paddingLeft: 8 + (depth + 1) * 14 }}
            title={`${original.path} · ${t('Original, read-only')}`}
            draggable
            onDragStart={(event) => drop.start(event, { ...original, isDirectory: false })}
            onDragEnd={drop.end}
            className={`${rowClass} ${menu.isSelected(original.path) ? 'bg-accent-500/25 text-slate-50' : original.path === activePath ? 'bg-slate-800 text-slate-50' : 'text-slate-500'}`}
            onClick={(event) => { if (menu.pick(event, { ...original, isDirectory: false })) return; onOpenFile(original.path, { original: true, preview: true }) }}
            onDoubleClick={() => onOpenFile(original.path, { original: true, permanent: true })}
            onContextMenu={(event) => menu.open(event, { ...original, isDirectory: false })}
            onKeyDown={(event) => menu.key(event, { ...original, isDirectory: false })}
          >
            <span className="w-3.5 shrink-0" />
            <FileIcon path={original.name} />
            <span className="truncate">{original.name}</span>
            <Lock size={11} className="ml-auto shrink-0 text-slate-600" aria-label={t('Original, read-only')} />
          </button>
        ))}
      </div>
    )
  }

  return (
    <div>
      <button
        type="button"
        data-tree-row="directory"
        data-tree-path={entry.path}
        data-depth={depth}
        style={indent}
        aria-expanded={expanded}
        title={entry.isProject ? t('Sub-project') : entry.emptiness === 'empty' ? t('Empty folder') : undefined}
        draggable={menu.renaming !== entry.path}
        onDragStart={(event) => drop.start(event, entry)}
        onDragEnd={drop.end}
        className={`group ${rowClass} ${entry.excluded ? 'opacity-50' : ''} text-slate-300 ${drop.target === entry.path ? 'bg-accent-500/20 ring-1 ring-inset ring-accent-400' : menu.isSelected(entry.path) ? 'bg-accent-500/25' : menu.selected === entry.path ? 'bg-slate-800/60' : ''}`}
        // Una cartella davvero vuota non si apre (si può comunque selezionare, creare dentro, rinominare o eliminare dal menu).
        onClick={(event) => { if (menu.pick(event, entry)) return; menu.select(entry.path); if (entry.emptiness !== 'empty' || expanded) onToggle(entry.path) }}
        onContextMenu={(event) => menu.open(event, entry)}
        onKeyDown={(event) => menu.key(event, entry)}
        onDragOver={(event) => drop.over(event, entry.path)}
        onDrop={(event) => drop.drop(event, entry.path)}
      >
        {entry.emptiness === 'empty' && !expanded ? <span className="w-3.5 shrink-0" /> : expanded ? <ChevronDown size={14} className="shrink-0" /> : <ChevronRight size={14} className="shrink-0" />}
        {entry.isProject
          ? <ProjectIcon directory={entry.path} size={14} fallback={<FolderRoot size={14} className="shrink-0 text-amber-400" aria-label={t('Sub-project')} />} />
          : <TreeFolder marks={entry.marks} open={expanded} />}
        {menu.renaming === entry.path ? <RenameInput entry={entry} onCommit={menu.commitRename} onCancel={menu.cancelRename} /> : <span className="truncate">{entry.name}</span>}
        {menu.renaming !== entry.path && <FolderActions path={entry.path} name={entry.name} menu={menu} />}
        <MarkIcons marks={entry.marks} />
      </button>
      {expanded && error && <p style={indent} className="py-1 text-xs text-rose-400">{error}</p>}
      {expanded && menu.creating?.parent === entry.path && <CreateRow depth={depth + 1} menu={menu} />}
      {expanded && children?.length === 0 && menu.creating?.parent !== entry.path && <p style={{ paddingLeft: 8 + (depth + 1) * 14 + 20 }} className="py-1 text-xs text-slate-500">{entry.emptiness === 'hidden' ? t('Only hidden files') : t('Empty')}</p>}
      {expanded && children?.map((child) => (
        <TreeNode key={child.path} entry={child} depth={depth + 1} activePath={activePath} refreshToken={refreshToken} expandedPaths={expandedPaths} onToggle={onToggle} onOpenFile={onOpenFile} drop={drop} menu={menu} />
      ))}
    </div>
  )
}

export default function FileExplorer({ project, activePath, refreshToken, expandedPaths, onToggle, onChooseProject, onOpenProject, onOpenFile, onStatus, onRenamed, onDeleted, onSettingsChanged, settingsVersion = 0, command = null, onCommandHandled, onFileCommand }) {
  // Il nome scelto nelle impostazioni del progetto (vuoto: si mostra il nome della cartella). Si rilegge quando le impostazioni cambiano.
  const [projectName, setProjectName] = useState('')
  const switcher = useRef(null)
  // Le azioni del menu File che valgono per un file Markdown, anche se non è aperto.
  function documentItems(entry) {
    if (entry.isDirectory || !/\.(md|markdown|mdown)$/i.test(entry.path)) return []
    const run = (name) => () => onFileCommand?.(name, entry.path)
    return [
      { separator: true },
      { label: t('Print…'), onClick: run('print') },
      {
        label: t('Export'),
        items: [
          { label: t('Word document (.docx)…'), onClick: run('export-docx') },
          { label: t('PDF document (.pdf)…'), onClick: run('export-pdf') },
          { label: t('Markdown with embedded images (.md)…'), onClick: run('export-markdown-embedded') },
        ],
      },
      { label: t('Extract the images of a Markdown file…'), onClick: run('extract-markdown-images') },
      { separator: true },
    ]
  }
  useEffect(() => {
    if (!project) { setProjectName(''); return undefined }
    let cancelled = false
    electronAPI.getProjectSettings().then((settings) => { if (!cancelled) setProjectName(String(settings?.name || '').trim()) }).catch(() => {})
    return () => { cancelled = true }
  }, [project, settingsVersion])
  const [entries, setEntries] = useState([])
  const [error, setError] = useState('')
  const [localRefresh, setLocalRefresh] = useState(0)
  const token = refreshToken + localRefresh
  const [dropTarget, setDropTarget] = useState(null)
  // Impostazioni di un sotto-progetto (lingua, contesto…): { path, name } della cartella.
  const [subSettings, setSubSettings] = useState(null)

  const [renaming, setRenaming] = useState(null)
  const treeRef = useRef(null)

  // Rida il focus alla riga di un percorso. L'albero si ridisegna (e le cartelle si rileggono) dopo una rinomina: si riprova per qualche fotogramma.
  const focusRow = (target) => {
    const same = (left, right) => left.replace(/[\\/]+/g, '/').toLowerCase() === right.replace(/[\\/]+/g, '/').toLowerCase()
    let attempts = 20
    const attempt = () => {
      const row = [...(treeRef.current?.querySelectorAll('[data-tree-path]') || [])].find((item) => same(item.dataset.treePath, target))
      if (row) { row.focus(); row.scrollIntoView({ block: 'nearest' }) } else if (attempts-- > 0) requestAnimationFrame(attempt)
    }
    requestAnimationFrame(attempt)
  }
  // Nuova cartella, nuovo documento o nuovo file di testo: { parent, type: 'directory' | 'file' | 'text' } con il nome in corso di digitazione.
  const [creating, setCreating] = useState(null)
  // Cartella "corrente": l'ultima cliccata (o quella del file cliccato). I pulsanti Nuova cartella / Nuovo documento della barra creano lì; senza selezione, nella radice.
  const [selectedFolder, setSelectedFolder] = useState(null)
  const [newName, setNewName] = useState('')
  const openMenu = useContext(ContextMenuContext)

  // Elimina uno o più elementi con una sola conferma. Il processo principale risponde con i percorsi eliminati: gli elementi e i loro originali (DOCX/PDF).
  const deleteEntries = async (paths) => {
    try {
      const deleted = await electronAPI.deletePaths(paths)
      if (deleted) {
        for (const item of deleted) onDeleted(item)
        setSelection([])
        setSelectedFolder(null)
        setLocalRefresh((value) => value + 1)
      }
    } catch (reason) {
      onStatus(t('Delete failed: {message}', { message: reason.message }))
    }
  }
  const deleteEntry = (entry) => deleteEntries([entry.path])

  // Accende o spegne un segno della cartella, poi rilegge l'albero.
  async function toggleMark(entry, mark) {
    try {
      await electronAPI.setFolderMark(entry.path, mark, !entry.marks?.includes(mark))
      setLocalRefresh((value) => value + 1)
    } catch (reason) {
      onStatus(t('Could not mark the folder: {message}', { message: reason.message }))
    }
  }

  // I segni della radice e se la sua riga è chiusa.
  const [rootMarks, setRootMarks] = useState([])
  const [rootClosed, setRootClosed] = useState(false)
  useEffect(() => { setRootClosed(false) }, [project])
  useEffect(() => {
    if (!project) { setRootMarks([]); return undefined }
    let cancelled = false
    electronAPI.rootFolderMarks().then((marks) => { if (!cancelled) setRootMarks(marks) }).catch(() => { if (!cancelled) setRootMarks([]) })
    return () => { cancelled = true }
  }, [project, token])

  async function createSubproject(entry) {
    try {
      await electronAPI.createSubproject(entry.path)
      setLocalRefresh((value) => value + 1)
      onStatus(t('“{name}” is now a sub-project', { name: entry.name }))
    } catch (reason) {
      onStatus(t('Could not create: {message}', { message: reason.message }))
    }
  }

  // Sotto-progetto → progetto autonomo: la cartella esce dal progetto (con la sua .ow) nel posto scelto dall'utente.
  async function moveSubprojectOut(entry) {
    try {
      const destination = await electronAPI.moveSubprojectOut(entry.path)
      if (!destination) return
      // Le schede aperte su file della cartella seguono lo spostamento (ora sono fuori dal progetto).
      onRenamed(entry.path, destination)
      setLocalRefresh((value) => value + 1)
      onStatus(t('“{name}” is now a standalone project: {path}', { name: entry.name, path: destination }))
    } catch (reason) {
      onStatus(t('Move failed: {message}', { message: reason.message }))
    }
  }

  // Progetto autonomo → sotto-progetto: sposta qui dentro la cartella di un altro progetto.
  async function moveProjectIn(directory) {
    try {
      const moved = await electronAPI.moveProjectIn(directory)
      if (!moved) return
      if (directory !== project && !expandedPaths.has(directory)) onToggle(directory)
      setLocalRefresh((value) => value + 1)
      onSettingsChanged?.()
      onStatus(t('“{name}” is now a sub-project', { name: moved.split(/[\\/]/).filter(Boolean).at(-1) }))
    } catch (reason) {
      onStatus(t('Move failed: {message}', { message: reason.message }))
    }
  }

  const creationTarget = () => selectedFolder || project
  // Cambiando progetto la cartella corrente non vale più.
  useEffect(() => { setSelectedFolder(null) }, [project])

  function startCreate(parent, type) {
    // La cartella di destinazione si apre, così la riga di creazione si vede dove comparirà il nuovo elemento.
    if (parent !== project && !expandedPaths.has(parent)) onToggle(parent)
    setRootClosed(false)
    setCreating({ parent, type })
    setNewName('')
  }

  function cancelCreate() {
    setCreating(null)
    setNewName('')
  }

  async function commitCreate() {
    const name = newName.trim()
    if (!name || !creating) return
    const { parent, type } = creating
    try {
      const created = await electronAPI.createEntry({ parent, name, type })
      cancelCreate()
      if (parent !== project && !expandedPaths.has(parent)) onToggle(parent)
      setLocalRefresh((value) => value + 1)
      // Il documento e il file di testo nuovi si aprono subito (il secondo nel lettore testuale, dove lo modifica solo l'utente).
      if (type === 'file' || type === 'text') onOpenFile(created)
    } catch (reason) {
      onStatus(t('Could not create: {message}', { message: reason.message }))
    }
  }

  // Menu contestuale (Apri, Rinomina, Elimina, Mostra nel file manager) e scorciatoie F2 / Canc.
  const menu = {
    renaming,
    creating,
    newName,
    setNewName,
    commitCreate,
    cancelCreate,
    selected: selectedFolder,
    select: setSelectedFolder,
    startCreate,
    isSelected: (path) => selection.some((item) => samePath(item, path)),
    // Clic con Ctrl/Cmd (aggiunge o toglie) o Maiusc (intervallo): cambia solo la selezione, non apre né espande. Il clic semplice seleziona solo quella riga e prosegue.
    pick(event, entry) {
      if (event.ctrlKey || event.metaKey) {
        setSelection((current) => (current.some((item) => samePath(item, entry.path)) ? current.filter((item) => !samePath(item, entry.path)) : [...current, entry.path]))
        anchorRef.current = entry.path
        return true
      }
      if (event.shiftKey) { selectRange(entry.path); return true }
      selectOnly(entry.path)
      return false
    },
    open(event, entry) {
      event.preventDefault()
      event.stopPropagation()
      // Tasto destro su una riga della selezione: il menu vale per tutta la selezione; su una riga fuori dalla selezione, questa diventa la selezione.
      const inSelection = selectionRef.current.some((item) => samePath(item, entry.path))
      if (selectionRef.current.length > 1 && inSelection) {
        const paths = topLevel(selectionRef.current)
        openMenu({
          x: event.clientX,
          y: event.clientY,
          items: [
            { label: t('{count} items selected', { count: paths.length }), disabled: true },
            { separator: true },
            { label: t('Copy'), hint: 'Ctrl+C', onClick: () => copyEntries(paths, false) },
            { label: t('Cut'), hint: 'Ctrl+X', onClick: () => copyEntries(paths, true) },
            { separator: true },
            { label: t('Delete'), hint: t('Del'), danger: true, onClick: () => deleteEntries(paths) },
          ],
        })
        return
      }
      if (!inSelection) selectOnly(entry.path)
      openMenu({
        x: event.clientX,
        y: event.clientY,
        items: [
          !entry.isDirectory && entry.openable !== false && { label: t('Open'), onClick: () => onOpenFile(entry.path) },
          ...documentItems(entry),
          entry.isDirectory && { label: t('New folder…'), onClick: () => startCreate(entry.path, 'directory') },
          entry.isDirectory && { label: t('New document…'), onClick: () => startCreate(entry.path, 'file') },
          entry.isDirectory && { label: t('New text file…'), onClick: () => startCreate(entry.path, 'text') },
          entry.isDirectory && { separator: true },
          entry.isDirectory && !entry.isProject && { label: t('Create sub-project…'), onClick: () => createSubproject(entry) },
          entry.isProject && { label: t('Sub-project settings…'), onClick: () => setSubSettings({ path: entry.path, name: entry.name }) },
          entry.isProject && { label: t('Open as project'), onClick: () => onOpenProject(entry.path) },
          entry.isProject && { label: t('Make standalone project…'), onClick: () => moveSubprojectOut(entry) },
          entry.isDirectory && { label: t('Move a project here…'), onClick: () => moveProjectIn(entry.path) },
          entry.isDirectory && { separator: true },
          entry.isDirectory && { label: t('Mark folder'), items: FOLDER_MARKS.map(({ id, label }) => ({ label, checked: Boolean(entry.marks?.includes(id)), onClick: () => toggleMark(entry, id) })) },
          entry.isDirectory && { separator: true },
          { label: t('Copy'), hint: 'Ctrl+C', onClick: () => copyToClipboard(entry, false) },
          { label: t('Cut'), hint: 'Ctrl+X', onClick: () => copyToClipboard(entry, true) },
          { label: t('Paste'), hint: 'Ctrl+V', onClick: () => pasteFromClipboard(entry.isDirectory ? entry.path : parentOf(entry.path)) },
          { separator: true },
          { label: t('Rename'), hint: 'F2', onClick: () => setRenaming(entry.path) },
          { label: t('Delete'), hint: t('Del'), danger: true, onClick: () => deleteEntry(entry) },
          { separator: true },
          { label: revealLabel, onClick: () => electronAPI.revealPath(entry.path) },
        ].filter(Boolean),
      })
    },
    key(event, entry) {
      if (renaming) return
      // Ctrl+C / Ctrl+X / Ctrl+V: appunti di file del sistema (si incolla anche nel file manager o in altri programmi, e viceversa).
      const together = selectionRef.current.length > 1 && selectionRef.current.some((item) => samePath(item, entry.path))
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.target === event.currentTarget) {
        const shortcut = event.key.toLowerCase()
        if ((shortcut === 'c' || shortcut === 'x') && together) { event.preventDefault(); copyEntries(topLevel(selectionRef.current), shortcut === 'x'); return }
        if (shortcut === 'c' || shortcut === 'x') { event.preventDefault(); copyToClipboard(entry, shortcut === 'x'); return }
        if (shortcut === 'v') { event.preventDefault(); pasteFromClipboard(entry.isDirectory ? entry.path : parentOf(entry.path)); return }
      }
      if (event.key === 'F2') { event.preventDefault(); setRenaming(entry.path) }
      if (event.key === 'Delete') { event.preventDefault(); if (together) deleteEntries(topLevel(selectionRef.current)); else deleteEntry(entry) }
    },
    cancelRename(entry, { keepFocus } = {}) {
      setRenaming(null)
      if (keepFocus && entry) focusRow(entry.path)
    },
    async commitRename(entry, newName, { keepFocus } = {}) {
      setRenaming(null)
      const name = newName.trim()
      if (!name || name === entry.name) { if (keepFocus) focusRow(entry.path); return }
      try {
        const destination = await electronAPI.renamePath({ path: entry.path, newName: name })
        onRenamed(entry.path, destination)
        // Gli originali (DOCX/PDF) mostrati sotto il documento prendono il nuovo nome con lui.
        const newStem = destination.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '')
        for (const original of entry.originals || []) onRenamed(original.path, `${parentOf(original.path)}${original.path.slice(parentOf(original.path).length, original.path.length - original.name.length)}${newStem}${original.name.replace(/^.*(\.[^.]*)$/, '$1')}`)
        setSelectedFolder(null)
        setLocalRefresh((value) => value + 1)
        if (keepFocus) focusRow(destination)
      } catch (reason) {
        onStatus(t('Rename failed: {message}', { message: reason.message }))
      }
    },
  }

  // Appunti di file del sistema: copiati o tagliati qui si incollano nel file manager o in altri programmi; quelli copiati altrove si incollano qui.
  const copyToClipboard = async (entry, cut) => {
    try {
      await electronAPI.copyFilesToClipboard({ paths: [entry.path], cut })
      onStatus(cut ? t('Cut: {name}', { name: entry.name }) : t('Copied: {name}', { name: entry.name }))
    } catch (reason) {
      onStatus(reason.message)
    }
  }
  // Più elementi negli appunti di sistema (copia o taglia).
  const copyEntries = async (paths, cut) => {
    try {
      await electronAPI.copyFilesToClipboard({ paths, cut })
      const name = t('{count} items', { count: paths.length })
      onStatus(cut ? t('Cut: {name}', { name }) : t('Copied: {name}', { name }))
    } catch (reason) {
      onStatus(reason.message)
    }
  }
  const pasteFromClipboard = async (directory) => {
    try {
      const result = await electronAPI.pasteFilesFromClipboard({ targetDirectory: directory })
      if (result.empty) { onStatus(t('The clipboard has no files')); return }
      for (const move of result.moved) onRenamed(move.from, move.to)
      setSelectedFolder(null)
      setLocalRefresh((value) => value + 1)
      const parts = []
      if (result.moved.length) parts.push(t('{count} moved', { count: result.moved.length }))
      if (result.copied.length) parts.push(t('{count} copied', { count: result.copied.length }))
      if (result.skipped) parts.push(t('{count} skipped (not supported or not usable here)', { count: result.skipped }))
      if (result.externalCut && result.copied.length) parts.push(t('the originals were left where they are'))
      onStatus(parts.join(' · ') || t('Nothing was pasted'))
      if (result.copied.length === 1 && !result.moved.length) focusRow(result.copied[0])
    } catch (reason) {
      onStatus(reason.message)
    }
  }

  // Trascinamento dei file. In uscita il file è trascinato dal sistema (si può rilasciare in un'altra applicazione o nel file manager,
  // per allegarlo o copiarlo lì). Lo stesso trascinamento, rilasciato nell'albero, sposta l'elemento se viene dal progetto; i file che
  // arrivano da fuori si copiano nella cartella sotto il puntatore, o nella radice del progetto.
  // Selezione multipla: i percorsi selezionati e il punto da cui parte la selezione con Maiusc. Ctrl/Cmd+clic aggiunge o toglie una riga, Maiusc+clic
  // (o Maiusc+frecce) seleziona l'intervallo, Ctrl/Cmd+A tutto, Esc annulla. Trascinamento, menu, copia, taglia ed elimina valgono per tutta la selezione.
  const [selection, setSelection] = useState([])
  const selectionRef = useRef([])
  selectionRef.current = selection
  const anchorRef = useRef(null)
  useEffect(() => { setSelection([]); anchorRef.current = null }, [project])
  const visibleRows = () => [...(treeRef.current?.querySelectorAll('[data-tree-path]') || [])].map((row) => row.dataset.treePath)
  // Un elemento dentro una cartella selezionata segue la cartella: non si conta a parte (non si trascina né si elimina due volte).
  const topLevel = (paths) => paths.filter((item) => !paths.some((other) => other !== item && isInsidePath(item, other)))
  const selectRange = (path) => {
    const rows = visibleRows()
    const to = rows.findIndex((row) => samePath(row, path))
    if (to === -1) return
    const found = rows.findIndex((row) => samePath(row, anchorRef.current ?? path))
    const from = found === -1 ? to : found
    setSelection(rows.slice(Math.min(from, to), Math.max(from, to) + 1))
  }
  const selectOnly = (path) => { setSelection([path]); anchorRef.current = path }

  // Cosa si sta trascinando dall'albero. Il trascinamento passa dal sistema, e una CARTELLA non sempre arriva al rilascio con il proprio percorso
  // tra i file del trascinamento (per i file sì): senza questo promemoria rilasciare una cartella in un'altra non faceva nulla. Si dimentica
  // appena il mouse si muove di nuovo (durante il trascinamento del sistema la pagina non riceve movimenti), così non resta addosso a un rilascio diverso.
  const internalDrag = useRef(null)
  useEffect(() => {
    const forget = () => { internalDrag.current = null }
    window.addEventListener('mousemove', forget, true)
    return () => window.removeEventListener('mousemove', forget, true)
  }, [])

  const drop = {
    target: dropTarget,
    start(event, entry) {
      event.preventDefault()
      // Una riga della selezione porta con sé tutta la selezione; una riga fuori dalla selezione parte da sola (e diventa la selezione).
      const together = selectionRef.current.length > 1 && selectionRef.current.some((item) => samePath(item, entry.path))
      const paths = together ? topLevel(selectionRef.current) : [entry.path]
      if (!together) selectOnly(entry.path)
      internalDrag.current = paths
      electronAPI.startDrag(paths)
    },
    end() {
      setDropTarget(null)
    },
    over(event, directory) {
      if (!hasFiles(event)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'copy'
      setDropTarget(directory)
    },
    async drop(event, directory) {
      if (!hasFiles(event)) return
      event.preventDefault()
      event.stopPropagation()
      setDropTarget(null)
      const dropped = droppedFiles(event.dataTransfer)
      let paths = electronAPI.getDroppedPaths(dropped)
      const dragged = internalDrag.current
      internalDrag.current = null
      if (dragged && paths.length < dragged.length) paths = dragged
      const folderName = directory === project ? name : directory.split(/[\\/]/).filter(Boolean).at(-1)
      // Un file senza percorso sul disco (un'immagine trascinata da una pagina web o da un'altra app, che la passa solo come dati): se ne salva il contenuto nella cartella.
      const pathless = dragged ? [] : dropped.filter((file) => file.size > 0 && !electronAPI.getDroppedPaths([file]).length)
      if (pathless.length) {
        try {
          const files = await Promise.all(pathless.map(async (file) => ({ name: file.name, mime: file.type, data: await fileToBase64(file) })))
          const result = await electronAPI.importFileData({ files, targetDirectory: directory })
          if (directory !== project && !expandedPaths.has(directory)) onToggle(directory)
          setLocalRefresh((value) => value + 1)
          onStatus(t('{copied} copied', { copied: result.copied.length }))
        } catch (reason) {
          onStatus(t('Copy failed: {message}', { message: reason.message }))
        }
        if (!paths.length) return
      }
      if (!paths.length) { onStatus(t('Could not read the path of the dropped items')); return }
      // Tutto ciò che viene dal progetto stesso si sposta (cronologia, note e memoria lo seguono, anche per un sotto-progetto).
      if (paths.every((item) => isInsideProject(item, project))) {
        let moved = 0
        // Un originale (DOCX/PDF) trascinato insieme al suo Markdown viaggia con lui: lo sposta il processo principale, qui si aggiornano solo le schede aperte.
        const stem = (item) => item.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').toLowerCase()
        const isOriginalOfListed = (item) => /\.(docx|pdf)$/i.test(item) && paths.some((other) => other !== item && /\.md$/i.test(other) && parentOf(other) === parentOf(item) && stem(other) === stem(item))
        const originals = paths.filter(isOriginalOfListed)
        for (const from of paths.filter((item) => !isOriginalOfListed(item))) {
          if (parentOf(from) === directory || from === directory) continue
          try {
            const destination = await electronAPI.moveIntoDirectory({ from, toDirectory: directory })
            if (destination !== from) {
              onRenamed(from, destination)
              moved += 1
              for (const original of originals.filter((item) => parentOf(item) === parentOf(from) && stem(item) === stem(from))) onRenamed(original, `${parentOf(destination)}${original.slice(parentOf(original).length)}`)
            }
          } catch (reason) {
            onStatus(t('Move failed: {message}', { message: reason.message }))
          }
        }
        if (moved) {
          setSelection([])
          setSelectedFolder(null)
          if (directory !== project && !expandedPaths.has(directory)) onToggle(directory)
          setLocalRefresh((value) => value + 1)
          onStatus(t('Moved to {folder}', { folder: folderName }))
        }
        return
      }
      try {
        const result = await electronAPI.importFiles({ paths, targetDirectory: directory })
        if (directory !== project && !expandedPaths.has(directory)) onToggle(directory)
        setLocalRefresh((value) => value + 1)
        onStatus(result.skipped.length
          ? t('{copied} copied, {skipped} not copied', { copied: result.copied.length, skipped: result.skipped.length })
          : t('{copied} copied', { copied: result.copied.length }))
      } catch (reason) {
        onStatus(t('Copy failed: {message}', { message: reason.message }))
      }
    },
  }

  useEffect(() => {
    if (!project) { setEntries([]); return }
    electronAPI.listDirectory(project).then((list) => { setEntries(list); setError('') }).catch((reason) => setError(reason.message))
  }, [project, token])

  // Documenti collegati al progetto: stanno altrove e si aprono (e si modificano) lì.
  const [links, setLinks] = useState([])
  useEffect(() => {
    if (!project) { setLinks([]); return }
    electronAPI.listLinks().then(setLinks).catch(() => setLinks([]))
  }, [project, token])
  const removeLink = async (link) => {
    try { setLinks(await electronAPI.removeLink(link.path)) } catch (reason) { setError(reason.message) }
  }
  // Aggiorna il collegamento: si sceglie il file a cui deve puntare (di solito lo stesso, spostato o rinominato).
  const updateLink = async (link) => {
    try {
      const updated = await electronAPI.updateLink(link.path)
      if (updated) { setLinks(updated); onStatus(t('Link updated')) }
    } catch (reason) {
      onStatus(t('Could not update the link: {message}', { message: reason.message }))
    }
  }
  // Cartelle di riferimento: stanno fuori dal progetto, l'assistente le legge (come @sigla/…) ma non le modifica; se spostate si ricollegano.
  const [references, setReferences] = useState([])
  // Il riquadro dei riferimenti è alto quanto le sue righe, fino al massimo scelto trascinando il bordo: mai meno di una riga, mai più di metà
  // dell'esplora file (se la finestra si rimpicciolisce il limite stringe, ma la scelta resta).
  const [explorer, setExplorer] = useState(null)
  const [explorerHeight, setExplorerHeight] = useState(0)
  const [referencesMax, setReferencesMax] = useState(() => Number(localStorage.getItem(REFERENCES_HEIGHT_KEY)) || REFERENCES_HEIGHT)
  const referencesMaxRef = useRef(referencesMax)
  useEffect(() => {
    if (!explorer) return undefined
    const observer = new ResizeObserver(() => setExplorerHeight(explorer.clientHeight))
    observer.observe(explorer)
    return () => observer.disconnect()
  }, [explorer])
  const referencesLimit = explorerHeight ? Math.max(REFERENCE_ROW, Math.floor(explorerHeight / 2) - REFERENCES_CHROME) : REFERENCES_HEIGHT
  const referencesHeight = Math.min(references.length * REFERENCE_ROW, referencesMax, referencesLimit)
  const resizeReferences = (height) => {
    referencesMaxRef.current = Math.round(Math.min(referencesLimit, Math.max(REFERENCE_ROW, height)))
    setReferencesMax(referencesMaxRef.current)
  }
  useEffect(() => {
    if (!project) { setReferences([]); return }
    electronAPI.listReferences().then(setReferences).catch(() => setReferences([]))
  }, [project, token])
  const addReference = async () => {
    try {
      const updated = await electronAPI.addReference()
      if (updated) { setReferences(updated); onStatus(t('Reference folder added')) }
    } catch (reason) { onStatus(reason.message) }
  }
  const relinkReference = async (reference) => {
    try {
      const updated = await electronAPI.updateReference(reference.name)
      if (updated) { setReferences(updated); onStatus(t('Reference updated')) }
    } catch (reason) { onStatus(reason.message) }
  }
  const removeReference = async (reference) => {
    try { setReferences(await electronAPI.removeReference(reference.name)) } catch (reason) { onStatus(reason.message) }
  }
  // Un riferimento approvato in via provvisoria sparisce alla chiusura del progetto, a meno che non lo si tenga.
  const keepReference = async (reference) => {
    try { setReferences(await electronAPI.keepReference(reference.name)); onStatus(t('Reference kept')) } catch (reason) { onStatus(reason.message) }
  }
  const openReferenceMenu = (event, reference) => {
    event.preventDefault()
    openMenu({
      x: event.clientX,
      y: event.clientY,
      items: [
        !reference.missing && { label: revealLabel, onClick: () => electronAPI.revealReference(reference.name).catch((reason) => onStatus(reason.message)) },
        reference.provisional && { label: t('Keep this reference'), onClick: () => keepReference(reference) },
        { label: t('Relink…'), onClick: () => relinkReference(reference) },
        { separator: true },
        { label: t('Remove reference'), danger: true, onClick: () => removeReference(reference) },
      ].filter(Boolean),
    })
  }
  const openLinkMenu = (event, link) => {
    event.preventDefault()
    openMenu({
      x: event.clientX,
      y: event.clientY,
      items: [
        !link.missing && { label: t('Open'), onClick: () => onOpenFile(link.path) },
        ...(link.missing ? [] : documentItems(link)),
        { label: t('Update link…'), onClick: () => updateLink(link) },
        !link.missing && { label: revealLabel, onClick: () => electronAPI.revealLink(link.path).catch((reason) => onStatus(reason.message)) },
        { separator: true },
        { label: t('Unlink'), danger: true, onClick: () => removeLink(link) },
      ].filter(Boolean),
    })
  }

  // Tolta la selezione: anche la cartella scelta come destinazione dei nuovi file, così si torna alla radice del progetto.
  const clearSelection = () => { setSelection([]); anchorRef.current = null; setSelectedFolder(null) }

  // Tasto destro sull'area libera: il menu del progetto (nuovo elemento nella radice, incolla, cartelle di riferimento, impostazioni…), le stesse azioni dei pulsanti
  // dell'intestazione. Prima si toglie la selezione, così «nuovo» agisce sulla radice e non sull'ultima cartella scelta.
  const openRootMenu = (event) => {
    event.preventDefault()
    clearSelection()
    openMenu({
      x: event.clientX,
      y: event.clientY,
      items: [
        { label: t('New folder…'), onClick: () => startCreate(project, 'directory') },
        { label: t('New document…'), onClick: () => startCreate(project, 'file') },
        { label: t('New text file…'), onClick: () => startCreate(project, 'text') },
        { separator: true },
        { label: t('Paste'), hint: 'Ctrl+V', onClick: () => pasteFromClipboard(project) },
        { separator: true },
        { label: t('Add a reference folder…'), onClick: addReference },
        { label: t('Move a project here…'), onClick: () => moveProjectIn(project) },
        { separator: true },
        { label: t('Mark folder'), items: FOLDER_MARKS.map(({ id, label }) => ({ label, checked: rootMarks.includes(id), onClick: () => toggleMark({ path: project, marks: rootMarks }, id) })) },
        { separator: true },
        { label: t('Refresh'), onClick: () => setLocalRefresh((value) => value + 1) },
        { label: t('Project settings'), onClick: () => setSubSettings({ path: project, name: projectName || project.split(/[\\/]/).filter(Boolean).at(-1) || project }) },
        { separator: true },
        { label: revealLabel, onClick: () => electronAPI.revealPath(project) },
      ],
    })
  }

  useEffect(() => {
    if (!subSettings) return undefined
    const closeOnEscape = (event) => { if (event.key === 'Escape') setSubSettings(null) }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [subSettings])

  // Un comando del menu «Progetto» (lo stesso dei pulsanti dell'intestazione): lo si esegue una volta sola, poi si dice a chi l'ha mandato.
  useEffect(() => {
    if (!command || !project) return
    if (command.name === 'project-new-folder') startCreate(creationTarget(), 'directory')
    else if (command.name === 'project-new-document') startCreate(creationTarget(), 'file')
    else if (command.name === 'project-add-reference') addReference()
    else if (command.name === 'project-move-here') moveProjectIn(project)
    else if (command.name === 'project-refresh') setLocalRefresh((value) => value + 1)
    onCommandHandled?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.id])

  if (!project) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <FolderOpen size={32} className="text-slate-500" />
        <p className="text-sm text-slate-400">{t('No project is open. The project folder is the working directory.')}</p>
        <button type="button" className="rounded-md bg-accent-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-accent-500" onClick={onChooseProject}>{t('Open folder')}</button>
      </div>
    )
  }

  const name = projectName || project.split(/[\\/]/).filter(Boolean).at(-1) || project

  // La tendina dei progetti: quelli dell'elenco (dello spazio di lavoro attivo), riletti a ogni apertura.
  async function openProjectList() {
    const rect = switcher.current.getBoundingClientRect()
    try {
      const projects = (await electronAPI.listProjects()).filter((item) => !item.missing)
      openMenu({
        x: rect.left,
        y: rect.bottom + 2,
        items: projects.map((item) => {
          const current = samePath(item.path, project)
          return { label: item.name, hint: current ? '✓' : undefined, bold: current, onClick: current ? undefined : () => Promise.resolve(onOpenProject(item.path)).catch((reason) => onStatus(reason.message)) }
        }),
      })
    } catch (reason) {
      onStatus(reason.message)
    }
  }

  return (
    <div ref={setExplorer} className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-slate-800 px-3 py-2">
        <div className="flex min-w-[9rem] flex-1 items-center gap-1">
          <ProjectAvatar directory={project} name={name} active size={28} />
          <button ref={switcher} type="button" aria-haspopup="menu" aria-label={`${t('Switch project')}: ${name}`} title={`${t('Switch project')}\n${project}`} className="flex min-w-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold uppercase tracking-wider text-slate-300 outline-none transition hover:bg-slate-800 hover:text-slate-50 focus-visible:ring-1 focus-visible:ring-accent-400" onClick={openProjectList}><span className="truncate">{name}</span><ChevronDown size={12} className="shrink-0 opacity-70" /></button>
          <button type="button" aria-label={revealLabel} title={`${revealLabel}\n${project}`} className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-50" onClick={() => electronAPI.openProjectFolder().catch((reason) => onStatus(reason.message))}><FolderOpen size={14} /></button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
        <button type="button" aria-label={t('Add a reference folder…')} title={t('Add a reference folder…')} className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-50" onClick={addReference}><Library size={14} /></button>
        <button type="button" aria-label={t('Move a project here…')} title={t('Move a project here…')} className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-50" onClick={() => moveProjectIn(project)}><FolderInput size={14} /></button>
        <button type="button" aria-label={t('Refresh')} title={t('Refresh')} className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-50" onClick={() => setLocalRefresh((value) => value + 1)}><RefreshCw size={14} /></button>
        <button type="button" aria-label={t('Edit the context for the AI')} title={t('Edit the context for the AI')} className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-50" onClick={() => onOpenFile(`${project.replace(/[\\/]+$/, '')}/.ow/context.md`)}><NotebookPen size={14} /></button>
        <button type="button" aria-label={t('Project settings')} title={t('Project settings')} className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-50" onClick={() => setSubSettings({ path: project, name })}><Settings size={14} /></button>
        </div>
      </div>
      {subSettings && (
        <ProjectSettings
          title={subSettings.name}
          path={subSettings.path}
          label={subSettings.path === project ? t('Project settings') : t('Sub-project settings')}
          onClose={() => setSubSettings(null)}
          onEditContext={(file) => { setSubSettings(null); onOpenFile(file) }}
          onChanged={() => onSettingsChanged?.()}
        />
      )}
      <div
        ref={treeRef}
        className={`min-h-0 flex-1 overflow-y-auto py-1 ${dropTarget === project ? 'bg-accent-500/10 ring-1 ring-inset ring-accent-400' : ''}`}
        onKeyDown={(event) => {
          // Selezione da tastiera (solo su una riga: i campi di rinomina e creazione tengono i loro tasti).
          if (event.target.matches?.('[data-tree-row]')) {
            if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'a') {
              event.preventDefault()
              setSelection(visibleRows())
              return
            }
            if (event.key === 'Escape' && selectionRef.current.length) { setSelection([]); return }
            if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              const rows = [...event.currentTarget.querySelectorAll('[data-tree-row]')]
              const next = rows[rows.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1)]
              event.preventDefault()
              if (next?.dataset.treePath) {
                if (anchorRef.current === null) anchorRef.current = event.target.dataset.treePath ?? null
                next.focus()
                next.scrollIntoView({ block: 'nearest' })
                selectRange(next.dataset.treePath)
              }
              return
            }
          }
          navigateTree(event, (row) => {
            // Una freccia semplice porta la selezione sulla riga raggiunta.
            if (row.dataset.treePath) selectOnly(row.dataset.treePath)
            else clearSelection()
            // Con un'immagine aperta, passare con le frecce su un'altra immagine la mostra nella stessa scheda (anteprima), senza togliere il focus all'albero.
            const target = row.dataset.treePath
            if (target && row.dataset.treeRow === 'file' && isImageFile(target) && isImageFile(activePath)) onOpenFile(target, { preview: true })
          })
        }}
        // L'area libera (ciò che non è una riga, un campo o un pulsante: anche sotto le righe, accanto alle sezioni e nel messaggio di cartella vuota): un clic toglie
        // la selezione (e la cartella scelta come destinazione dei nuovi file: si torna alla radice del progetto), il tasto destro apre il menu del progetto.
        onClick={(event) => { if (isEmptyArea(event)) clearSelection() }}
        onContextMenu={(event) => { if (!event.defaultPrevented && isEmptyArea(event)) openRootMenu(event) }}
        onDragOver={(event) => drop.over(event, project)}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDropTarget(null) }}
        onDrop={(event) => drop.drop(event, project)}
      >
        {error &&<p className="px-3 py-2 text-xs text-rose-400">{error}</p>}
        {/* La radice del progetto, come una cartella: si segna, ci si crea e ci si rilascia. Non ha data-tree-path: non si seleziona, non si rinomina e non si elimina. */}
        <button
          type="button"
          data-tree-row="directory"
          data-tree-root
          data-depth={0}
          style={{ paddingLeft: 8 }}
          aria-expanded={!rootClosed}
          title={project}
          className={`group flex w-full items-center gap-1.5 py-1 pr-2 text-left text-sm text-slate-300 outline-none transition hover:bg-slate-800/70 focus-visible:bg-slate-800 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent-400 ${rootMarks.includes('excluded') ? 'opacity-50' : ''}`}
          onClick={() => { clearSelection(); setSelectedFolder(project); setRootClosed((value) => !value) }}
          onContextMenu={openRootMenu}
          onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'v') { event.preventDefault(); pasteFromClipboard(project) } }}
          onDragOver={(event) => drop.over(event, project)}
          onDrop={(event) => drop.drop(event, project)}
        >
          {rootClosed ? <ChevronRight size={14} className="shrink-0" /> : <ChevronDown size={14} className="shrink-0" />}
          <TreeFolder marks={rootMarks} open={!rootClosed} Plain={FolderRoot} />
          <span className="truncate font-medium">{name}</span>
          <FolderActions path={project} name={name} menu={menu} />
          <MarkIcons marks={rootMarks} />
        </button>
        {!rootClosed && (
          <>
            {!error && entries.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">{t('No documents (.md, .docx, .pdf) in this folder. Drop files here to copy them.')}</p>}
            {creating?.parent === project && <CreateRow depth={1} menu={menu} />}
            {entries.map((entry) => (
              <TreeNode key={entry.path} entry={entry} depth={1} activePath={activePath} refreshToken={token} expandedPaths={expandedPaths} onToggle={onToggle} onOpenFile={onOpenFile} drop={drop} menu={menu} />
            ))}
          </>
        )}
        {links.length > 0 && (
          <div className="mt-2 border-t border-slate-800 pt-1">
            <h3 className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500" title={t('Documents outside the project folder, linked here: they are opened and edited where they are, not copied.')}><Link2 size={12} /> {t('Linked documents')}</h3>
            {links.map((link) => (
              <div key={link.path} data-aside-row onContextMenu={(event) => openLinkMenu(event, link)} className={`group flex items-center pr-1 text-sm transition hover:bg-slate-800/70 ${link.path === activePath ? 'bg-slate-800 text-slate-50' : link.missing ? 'text-slate-600' : 'text-slate-400'}`}>
                <button type="button" disabled={link.missing} title={link.missing ? `${link.path} · ${t('File not found')}` : link.path} className="flex min-w-0 flex-1 items-center gap-1.5 py-1 pl-3 text-left disabled:cursor-not-allowed" onClick={() => onOpenFile(link.path, { preview: true })} onDoubleClick={() => onOpenFile(link.path, { permanent: true })}>
                  <span className="w-3.5 shrink-0" />
                  <FileText size={14} className={`shrink-0 ${link.missing ? 'text-slate-600' : 'text-accent-400'}`} />
                  <span className={`truncate ${link.missing ? 'line-through' : ''}`}>{link.name}</span>
                </button>
                {link.missing && <button type="button" aria-label={t('Update link…')} title={t('Update link…')} className="rounded p-1 text-amber-500 transition hover:bg-slate-700 hover:text-amber-300" onClick={() => updateLink(link)}><Link2 size={12} /></button>}
                <button type="button" aria-label={t('Unlink')} title={t('Unlink (the file is not touched)')} className="rounded p-1 text-slate-500 opacity-0 transition hover:bg-slate-700 hover:text-slate-50 group-hover:opacity-100 focus:opacity-100" onClick={() => removeLink(link)}><X size={12} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
      {references.length > 0 && (
        <div
          className="relative shrink-0 border-t border-slate-800 py-1"
          // Qui non si rilascia nulla: i riferimenti sono in sola lettura.
          onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'none' }}
          onDrop={(event) => event.preventDefault()}
        >
          <h3 className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500" title={t('Folders outside the project, linked here as references: the assistant can read them (as @name/…) but never changes them.')}><Library size={12} /> {t('References')}</h3>
          {references.length > 1 && <PanelResizer side="bottom" label={t('References panel height')} width={referencesHeight} min={REFERENCE_ROW} max={referencesLimit} defaultWidth={REFERENCES_HEIGHT} onChange={resizeReferences} onCommit={() => localStorage.setItem(REFERENCES_HEIGHT_KEY, String(referencesMaxRef.current))} />}
          <div className="overflow-y-auto" style={{ maxHeight: Math.min(referencesMax, referencesLimit) }}>
            {references.map((reference) => (
              <div key={reference.name} data-aside-row onContextMenu={(event) => openReferenceMenu(event, reference)} className={`group flex items-center pr-1 text-sm transition hover:bg-slate-800/70 ${reference.missing ? 'text-slate-600' : 'text-slate-400'}`}>
                <button type="button" title={reference.missing ? `${reference.path} · ${t('Folder not found')}` : `${reference.path}\n${t('Click to open the folder in the file manager')}`} className="flex min-w-0 flex-1 items-center gap-1.5 py-1 pl-3 text-left" onClick={() => (reference.missing ? relinkReference(reference) : electronAPI.revealReference(reference.name).catch((reason) => onStatus(reason.message)))}>
                  <span className="w-3.5 shrink-0" />
                  <Folder size={14} className={`shrink-0 ${reference.missing ? 'text-slate-600' : 'text-accent-400'}`} />
                  <span className={`truncate ${reference.missing ? 'line-through' : ''}`}>@{reference.name}</span>
                  <Lock size={11} className="shrink-0 text-slate-600" aria-label={t('Read-only for the assistant')} />
                  {reference.provisional && <span className="shrink-0 text-[10px] uppercase tracking-wider text-amber-500" title={t('Approved provisionally: it is removed when the project is closed, unless you keep it.')}>{t('provisional')}</span>}
                </button>
                {reference.provisional && <button type="button" aria-label={t('Keep this reference')} title={t('Keep this reference')} className="rounded p-1 text-slate-500 transition hover:bg-slate-700 hover:text-slate-50" onClick={() => keepReference(reference)}><Pin size={12} /></button>}
                {reference.missing && <button type="button" aria-label={t('Relink…')} title={t('Relink…')} className="rounded p-1 text-amber-500 transition hover:bg-slate-700 hover:text-amber-300" onClick={() => relinkReference(reference)}><Link2 size={12} /></button>}
                <button type="button" aria-label={t('Remove reference')} title={t('Remove reference (the folder is not touched)')} className="rounded p-1 text-slate-500 opacity-0 transition hover:bg-slate-700 hover:text-slate-50 group-hover:opacity-100 focus:opacity-100" onClick={() => removeReference(reference)}><X size={12} /></button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
