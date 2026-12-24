import { useCallback, useEffect, useState } from 'react'
import { Archive, ArchiveRestore, Bot, Check, FolderInput, Globe, Link2, Pencil, Trash2, User, X } from 'lucide-react'
import { formatDateTime, t } from '../i18n/index.js'

const electronAPI = window.electronAPI

const fieldClass = 'w-full resize-y rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-sm text-slate-100 outline-none focus:border-accent-400'
const smallButton = 'flex items-center gap-1 rounded px-2 py-1 text-xs transition'
const baseName = (path) => path.split('/').filter(Boolean).at(-1) || path

/** Memoria del progetto: informazioni importanti salvate dall'assistente o dall'utente, ognuna con i file a cui si applica. */
export default function MemoryPanel({ project, memoryVersion, activePath, onOpenFile, onStatus, onChanged }) {
  const [entries, setEntries] = useState([])
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(null) // { id, text }
  const [error, setError] = useState('')
  const [history, setHistory] = useState(false)
  const [globalDraft, setGlobalDraft] = useState(false)

  const refresh = useCallback(async () => {
    if (!project) { setEntries([]); return }
    try { setEntries((await electronAPI.listMemory()).slice().reverse()) } catch (reason) { setError(reason.message) }
  }, [project])

  useEffect(() => { refresh() }, [refresh, memoryVersion])

  async function run(action) {
    setError('')
    try { await action(); await refresh(); onChanged?.() } catch (reason) { setError(reason.message); onStatus?.(reason.message) }
  }

  const add = () => run(async () => {
    if (!draft.trim()) return
    await electronAPI.addMemory({ text: draft, files: activePath && !globalDraft ? [activePath] : [], author: 'user', ...(globalDraft ? { scope: 'global' } : {}) })
    setDraft('')
  })

  const save = (entry) => run(async () => {
    await electronAPI.updateMemory(entry.id, { text: editing.text })
    setEditing(null)
  })

  const setFiles = (entry, files) => run(() => electronAPI.updateMemory(entry.id, { files }))

  const superseded = entries.filter((entry) => entry.status === 'superseded').length
  // Le proposte in testa, da confermare; le scartate non si mostrano (restano solo perché non vengano riproposte).
  const proposals = entries.filter((entry) => entry.status === 'proposed')
  const shown = [...proposals, ...entries.filter((entry) => !entry.status || (history && entry.status === 'superseded'))]
  const replacement = (entry) => {
    const id = entry.supersededBy || entry.replaces
    const next = id && entries.find((item) => item.id === id)
    return next ? next.title || next.text : ''
  }

  if (!project) return <p className="px-3 py-3 text-xs text-slate-500">{t('Open a project to use the memory.')}</p>

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid gap-1.5 border-b border-slate-800 px-3 pb-3">
        <textarea
          rows={3}
          value={draft}
          placeholder={t('Write something worth remembering…')}
          className={fieldClass}
          aria-label={t('Project memory')}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="flex items-center justify-between gap-2">
          <label className="flex shrink-0 cursor-pointer items-center gap-1 text-xs text-slate-400" title={t('It holds beyond this project: for the projects of the active workspace.')}>
            <input type="checkbox" className="accent-accent-500" checked={globalDraft} onChange={(event) => setGlobalDraft(event.target.checked)} />
            {t('Global')}
          </label>
          <span className="min-w-0 flex-1 truncate text-xs text-slate-500" title={activePath || ''}>{activePath && !globalDraft ? `🔗 ${baseName(activePath)}` : ''}</span>
          <button type="button" disabled={!draft.trim()} className={`${smallButton} bg-accent-600 text-white hover:bg-accent-500 disabled:opacity-50`} onClick={add}>{t('Add')}</button>
        </div>
      </div>

      {error && <p className="px-3 py-2 text-xs text-rose-400">{error}</p>}

      {proposals.length > 0 && <p className="border-b border-slate-800/60 px-3 py-1.5 text-xs text-accent-400">{t('To confirm ({count}): not considered until you accept them.', { count: proposals.length })}</p>}

      {superseded > 0 && (
        <button type="button" aria-pressed={history} className="border-b border-slate-800/60 px-3 py-1.5 text-left text-xs text-slate-500 hover:text-slate-200" onClick={() => setHistory((value) => !value)}>
          {history ? t('Hide superseded') : t('Show superseded ({count})', { count: superseded })}
        </button>
      )}

      <ul className="min-h-0 flex-1 overflow-y-auto">
        {shown.map((entry) => (
          <li key={entry.id} className={`border-b border-slate-800/60 px-3 py-2.5 ${entry.status === 'superseded' ? 'opacity-60' : ''} ${entry.status === 'proposed' ? 'border-l-2 border-l-accent-400 bg-accent-500/5' : ''}`}>
            <span className="flex items-center gap-1.5 text-xs text-slate-500" title={entry.author === 'ai' ? t('Written by the assistant') : t('Written by you')}>
              {entry.author === 'ai' ? <Bot size={12} /> : <User size={12} />}
              {formatDateTime(entry.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}
              {entry.origin && <span className="truncate text-amber-400" title={t('Memory of the sub-project {name}', { name: entry.origin })}>· {entry.origin}</span>}
            </span>
            {entry.scope === 'global' && (
              <button type="button" className="mt-1 flex max-w-full items-center gap-1 text-xs text-accent-400 hover:text-slate-50" title={entry.workspace ? t('Make it hold in all workspaces') : t('Keep it in the active workspace only')} onClick={() => run(() => electronAPI.updateMemory(entry.id, { everywhere: Boolean(entry.workspace) }))}>
                <Globe size={12} className="shrink-0" />
                <span className="truncate">{t('Global')} · {entry.workspace ? entry.workspaceName || t('Workspace no longer present') : t('all workspaces')}</span>
              </button>
            )}
            {entry.status === 'superseded' && (
              <span className="mt-1 block truncate text-xs text-amber-400" title={replacement(entry)}>
                {t('Superseded on {date}', { date: formatDateTime(entry.supersededAt, { dateStyle: 'medium' }) })}
                {replacement(entry) && ` · ${t('replaced by: {text}', { text: replacement(entry) })}`}
              </span>
            )}
            {entry.status === 'proposed' && replacement(entry) && <span className="mt-1 block truncate text-xs text-amber-400" title={replacement(entry)}>{t('would replace: {text}', { text: replacement(entry) })}</span>}
            {entry.title && <span className="mt-1 block text-sm font-semibold text-slate-100">{entry.title}</span>}
            {editing?.id === entry.id ? (
              <div className="mt-1 grid gap-1.5">
                <textarea autoFocus rows={4} value={editing.text} className={fieldClass} onChange={(event) => setEditing({ id: entry.id, text: event.target.value })} onKeyDown={(event) => { if (event.key === 'Escape') setEditing(null) }} />
                <div className="flex gap-1">
                  <button type="button" disabled={!editing.text.trim()} className={`${smallButton} bg-accent-600 text-white hover:bg-accent-500 disabled:opacity-50`} onClick={() => save(entry)}><Check size={12} /> {t('Save')}</button>
                  <button type="button" className={`${smallButton} text-slate-400 hover:bg-slate-800 hover:text-slate-50`} onClick={() => setEditing(null)}>{t('Cancel')}</button>
                </div>
              </div>
            ) : (
              <span className="mt-1 block whitespace-pre-wrap text-sm text-slate-200">{entry.text}</span>
            )}
            {entry.files?.length > 0 && (
              <span className="mt-1.5 flex flex-wrap gap-1">
                {entry.files.map((file) => (
                  <span key={file} className="flex max-w-full items-center gap-1 rounded-full border border-slate-700 py-0.5 pl-2 pr-1 text-xs text-slate-300" title={file}>
                    <button type="button" className="truncate hover:text-slate-50" onClick={() => onOpenFile(file)}>{baseName(file)}</button>
                    <button type="button" aria-label={t('Unlink {file}', { file: baseName(file) })} title={t('Unlink {file}', { file: baseName(file) })} className="rounded-full p-0.5 text-slate-500 hover:bg-slate-700 hover:text-slate-50" onClick={() => setFiles(entry, entry.files.filter((item) => item !== file))}><X size={10} /></button>
                  </span>
                ))}
              </span>
            )}
            <div className="mt-1.5 flex flex-wrap gap-1">
              {entry.status === 'proposed' && (
                <>
                  <button type="button" className={`${smallButton} bg-accent-600 text-white hover:bg-accent-500`} onClick={() => run(() => electronAPI.updateMemory(entry.id, { status: 'current' }))}><Check size={12} /> {t('Accept')}</button>
                  <button type="button" className={`${smallButton} text-slate-400 hover:bg-slate-800 hover:text-rose-400`} onClick={() => run(() => electronAPI.updateMemory(entry.id, { status: 'rejected' }))}><X size={12} /> {t('Discard')}</button>
                </>
              )}
              <button type="button" aria-label={t('Edit')} title={t('Edit')} className={`${smallButton} text-slate-400 hover:bg-slate-800 hover:text-slate-50`} onClick={() => setEditing({ id: entry.id, text: entry.text })}><Pencil size={12} /></button>
              {entry.scope !== 'global' && activePath && !entry.files?.includes(activePath) && (
                <button type="button" className={`${smallButton} text-slate-400 hover:bg-slate-800 hover:text-slate-50`} title={t('Link the active document')} onClick={() => setFiles(entry, [...(entry.files || []), activePath])}><Link2 size={12} /> {baseName(activePath)}</button>
              )}
              {entry.status !== 'proposed' && (
                <>
                  {entry.status === 'superseded'
                    ? <button type="button" aria-label={t('Make current again')} title={t('Make current again')} className={`${smallButton} text-slate-400 hover:bg-slate-800 hover:text-slate-50`} onClick={() => run(() => electronAPI.updateMemory(entry.id, { status: 'current' }))}><ArchiveRestore size={12} /></button>
                    : <button type="button" aria-label={t('Mark as superseded')} title={t('Mark as superseded (kept in the history, no longer considered)')} className={`${smallButton} text-slate-400 hover:bg-slate-800 hover:text-slate-50`} onClick={() => run(() => electronAPI.updateMemory(entry.id, { status: 'superseded' }))}><Archive size={12} /></button>}
                  {entry.status !== 'superseded' && (
                <button type="button" aria-label={entry.scope === 'global' ? t('Move to this project') : t('Move to the global memory')} title={entry.scope === 'global' ? t('Move to this project') : t('Move to the global memory')} className={`${smallButton} text-slate-400 hover:bg-slate-800 hover:text-slate-50`} onClick={() => run(() => electronAPI.updateMemory(entry.id, { scope: entry.scope === 'global' ? 'project' : 'global' }))}>{entry.scope === 'global' ? <FolderInput size={12} /> : <Globe size={12} />}</button>
              )}
              <button type="button" aria-label={t('Delete from memory')} title={t('Delete from memory')} className={`${smallButton} ml-auto text-slate-500 hover:bg-slate-800 hover:text-rose-400`} onClick={() => run(() => electronAPI.deleteMemory(entry.id))}><Trash2 size={12} /></button>
                </>
              )}
            </div>
          </li>
        ))}
        {!shown.length && <li className="px-3 py-2 text-xs text-slate-500">{t('No memories yet. The assistant saves important information here, or you can add it yourself.')}</li>}
      </ul>
    </div>
  )
}
