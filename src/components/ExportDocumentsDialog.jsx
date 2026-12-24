import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, GripVertical, Plus, Search, X } from 'lucide-react'
import Switch from './Switch.jsx'
import { t } from '../i18n/index.js'

const electronAPI = window.electronAPI
const fieldClass = 'w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-accent-400'
const rowButton = 'shrink-0 rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-50 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400'
const MAX_FILES = 60

const split = (relative) => {
  const index = relative.lastIndexOf('/')
  return index < 0 ? ['', relative] : [relative.slice(0, index + 1), relative.slice(index + 1)]
}

// «Esporta più documenti»: si scelgono i documenti del progetto (elenco con filtro a sinistra) e si ordinano (elenco a destra, trascinando o con le frecce);
// il risultato è un solo PDF o Word, ogni documento su una pagina nuova, con titolo e indice a scelta. Il file si sceglie alla fine con la finestra di salvataggio.
export default function ExportDocumentsDialog({ onClose, onDone }) {
  const [data, setData] = useState(null)
  const [selected, setSelected] = useState([])
  const [filter, setFilter] = useState('')
  const [format, setFormat] = useState('pdf')
  const [title, setTitle] = useState('')
  const [toc, setToc] = useState(false)
  const [pageBreaks, setPageBreaks] = useState(true)
  const [dragging, setDragging] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { electronAPI.listExportCandidates().then(setData).catch((reason) => setError(reason.message)) }, [])
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape' && !busy) { event.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose, busy])

  const chosen = useMemo(() => new Set(selected), [selected])
  const shown = useMemo(() => {
    const wanted = filter.trim().toLowerCase()
    return (data?.files || []).filter((file) => !wanted || file.toLowerCase().includes(wanted))
  }, [data, filter])
  const addable = shown.filter((file) => !chosen.has(file))
  const full = selected.length >= MAX_FILES

  const add = (files) => setSelected((current) => [...current, ...files.filter((file) => !current.includes(file))].slice(0, MAX_FILES))
  const remove = (file) => setSelected((current) => current.filter((item) => item !== file))
  const move = (from, to) => setSelected((current) => {
    if (to < 0 || to >= current.length || from === to) return current
    const next = [...current]
    next.splice(to, 0, next.splice(from, 1)[0])
    return next
  })

  async function run() {
    setBusy(true)
    setError('')
    try {
      const result = await electronAPI.exportDocuments({ files: selected, format, title: title.trim(), toc, pageBreaks })
      if (result) onDone?.(result)
      if (result) onClose()
    } catch (reason) {
      setError(reason.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label={t('Export several documents')} className="my-4 grid w-full max-w-4xl gap-4 rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-200 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">{t('Export several documents')}</h3>
            <p className="mt-1 text-xs text-slate-500">{t('Choose the documents of the project and put them in order: they become one PDF or Word file, each document on a new page. The saved files are used: save the open documents first.')}</p>
          </div>
          <button type="button" aria-label={t('Close')} title={t('Close (Esc)')} className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-50" onClick={onClose}><X size={16} /></button>
        </div>

        {data && !data.project && <p className="text-sm text-slate-400">{t('Open a project to export its documents.')}</p>}
        {data?.project && (
          <div className="grid gap-4 md:grid-cols-2">
            <section className="grid min-w-0 content-start gap-2" aria-label={t('Documents of the project')}>
              <div className="flex items-center gap-2">
                <label className="relative min-w-0 flex-1">
                  <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input className={`${fieldClass} pl-8`} type="search" aria-label={t('Search documents')} placeholder={t('Search documents')} value={filter} onChange={(event) => setFilter(event.target.value)} />
                </label>
                <button type="button" className="shrink-0 rounded-md px-2.5 py-2 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40" disabled={!addable.length || full} onClick={() => add(addable)}>{t('Add all shown')}</button>
              </div>
              <ul className="max-h-80 overflow-y-auto rounded-lg border border-slate-800">
                {shown.map((file) => {
                  const [folder, name] = split(file)
                  return (
                    <li key={file} className="flex items-center gap-2 border-b border-slate-800/60 px-2 py-1.5 text-sm last:border-b-0">
                      <button type="button" className="min-w-0 flex-1 truncate text-left disabled:opacity-40" disabled={chosen.has(file) || full} title={file} onDoubleClick={() => add([file])} onClick={() => add([file])}>
                        <span className="text-slate-500">{folder}</span><span className="text-slate-100">{name}</span>
                      </button>
                      <button type="button" aria-label={t('Add {name}', { name: file })} title={t('Add')} className={rowButton} disabled={chosen.has(file) || full} onClick={() => add([file])}><Plus size={14} /></button>
                    </li>
                  )
                })}
                {!shown.length && <li className="px-3 py-3 text-sm text-slate-500">{data.files.length ? t('No document matches.') : t('This project has no Markdown documents.')}</li>}
              </ul>
            </section>

            <section className="grid min-w-0 content-start gap-2" aria-label={t('To export, in this order')}>
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-medium text-slate-100">{t('To export, in this order')} <span className="font-normal text-slate-500">{selected.length}/{MAX_FILES}</span></h4>
                <button type="button" className="rounded-md px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40" disabled={!selected.length} onClick={() => setSelected([])}>{t('Clear')}</button>
              </div>
              <ol className="max-h-80 min-h-24 overflow-y-auto rounded-lg border border-slate-800">
                {selected.map((file, index) => {
                  const [folder, name] = split(file)
                  return (
                    <li
                      key={file}
                      draggable
                      onDragStart={() => setDragging(index)}
                      onDragOver={(event) => { if (dragging !== null) event.preventDefault() }}
                      onDrop={(event) => { event.preventDefault(); if (dragging !== null) move(dragging, index); setDragging(null) }}
                      onDragEnd={() => setDragging(null)}
                      className={`flex items-center gap-1.5 border-b border-slate-800/60 px-2 py-1.5 text-sm last:border-b-0 ${dragging === index ? 'opacity-40' : ''}`}
                    >
                      <GripVertical size={14} className="shrink-0 cursor-grab text-slate-600" aria-hidden="true" />
                      <span className="w-6 shrink-0 text-right text-xs text-slate-500">{index + 1}</span>
                      <span className="min-w-0 flex-1 truncate" title={file}><span className="text-slate-500">{folder}</span><span className="text-slate-100">{name}</span></span>
                      <button type="button" aria-label={t('Move up')} title={t('Move up')} className={rowButton} disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp size={14} /></button>
                      <button type="button" aria-label={t('Move down')} title={t('Move down')} className={rowButton} disabled={index === selected.length - 1} onClick={() => move(index, index + 1)}><ArrowDown size={14} /></button>
                      <button type="button" aria-label={t('Remove')} title={t('Remove')} className={rowButton} onClick={() => remove(file)}><X size={14} /></button>
                    </li>
                  )
                })}
                {!selected.length && <li className="px-3 py-3 text-sm text-slate-500">{t('Add documents from the list. Drag them, or use the arrows, to change the order.')}</li>}
              </ol>
            </section>
          </div>
        )}

        {data?.project && (
          <div className="grid gap-3 rounded-lg border border-slate-800 p-3 text-sm text-slate-300">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <div role="radiogroup" aria-label={t('Format')} className="flex items-center gap-4">
                {[['pdf', 'PDF'], ['docx', 'Word (.docx)']].map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2"><input type="radio" name="export-format" checked={format === value} onChange={() => setFormat(value)} /> {label}</label>
                ))}
              </div>
              <label className="flex items-center gap-2"><Switch checked={toc} onChange={setToc} label={t('Table of contents')} /> {t('Table of contents')}</label>
              <label className="flex items-center gap-2"><Switch checked={pageBreaks} onChange={setPageBreaks} label={t('Each document on a new page')} /> {t('Each document on a new page')}</label>
            </div>
            <label className="grid gap-1">{t('Title (first page, optional)')}
              <input className={fieldClass} value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
            </label>
          </div>
        )}

        {error && <p className="text-sm text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded-md px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50" disabled={busy} onClick={onClose}>{t('Cancel')}</button>
          <button type="button" className="rounded-md bg-accent-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-accent-500 disabled:opacity-50" disabled={busy || !selected.length || !data?.project} onClick={run}>{busy ? t('Exporting…') : t('Export…')}</button>
        </div>
      </div>
    </div>
  )
}
