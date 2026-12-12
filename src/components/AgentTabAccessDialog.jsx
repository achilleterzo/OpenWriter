import { useEffect, useMemo, useState } from 'react'
import { Plus, Search, X } from 'lucide-react'
import { t } from '../i18n/index.js'
import { addAgentTabEntry, normalizeAgentTabEntry, readAgentTabAccess, revokeAgentTab } from '../lib/agentTabAccess.js'

const fieldClass = 'w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-accent-400'
const iconButton = 'shrink-0 text-slate-400 transition hover:text-accent-400'

// Finestra dei permessi sulla scheda dell'utente (Impostazioni > Strumenti, sotto l'Isolamento web): l'elenco delle pagine e dei domini che gli agenti esterni
// possono guardare senza chiedere, con un filtro per trovarne uno e un campo per aggiungerne in anticipo (vedi agentTabAccess.js). `onChange` riceve l'elenco
// aggiornato, così la sezione che l'ha aperta può mostrare i totali.
export default function AgentTabAccessDialog({ onClose, onChange }) {
  const [access, setAccess] = useState(readAgentTabAccess)
  const [filter, setFilter] = useState('')
  const [kind, setKind] = useState('domain')
  const [entry, setEntry] = useState('')
  const [invalid, setInvalid] = useState(false)

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  const refresh = () => { const next = readAgentTabAccess(); setAccess(next); onChange?.(next) }
  const remove = (entryKind, value) => { revokeAgentTab(entryKind, value); refresh() }
  function add(event) {
    event.preventDefault()
    if (!addAgentTabEntry(kind, entry)) { setInvalid(true); return }
    setEntry('')
    setInvalid(false)
    refresh()
  }

  const total = access.domains.length + access.pages.length
  const shown = useMemo(() => {
    const wanted = filter.trim().toLowerCase()
    const all = [...access.domains.map((value) => ['domain', value]), ...access.pages.map((value) => ['page', value])]
    return (wanted ? all.filter(([, value]) => value.toLowerCase().includes(wanted)) : all).sort(([, left], [, right]) => left.localeCompare(right))
  }, [access, filter])
  const preview = entry.trim() ? normalizeAgentTabEntry(kind, entry) : ''

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label={t('Pages and domains allowed')} className="my-4 grid w-full max-w-2xl gap-4 rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-200 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">{t('Pages and domains allowed')}</h3>
            <p className="mt-1 text-xs text-slate-500">{t('With Web isolation on, an external agent asks before reading or capturing the tab you have in front, unless you allowed that page or that domain. A domain is that exact site name: www.example.com and example.com are different, and subdomains are not included.')}</p>
          </div>
          <button type="button" aria-label={t('Close')} title={t('Close (Esc)')} className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-50" onClick={onClose}><X size={16} /></button>
        </div>

        <form className="grid gap-2 rounded-lg border border-slate-800 p-3" onSubmit={add}>
          <span className="text-sm text-slate-300">{t('Allow in advance')}</span>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label={t('Kind')} className="rounded-md border border-slate-700 bg-slate-800 px-2 py-2 text-sm text-slate-100 outline-none focus:border-accent-400" value={kind} onChange={(event) => { setKind(event.target.value); setInvalid(false) }}>
              <option value="domain">{t('Domain')}</option>
              <option value="page">{t('Page')}</option>
            </select>
            <input value={entry} aria-label={kind === 'domain' ? t('Domain') : t('Page address')} placeholder={kind === 'domain' ? 'example.com' : 'https://example.com/page'} aria-invalid={invalid} className={`${fieldClass} min-w-0 flex-1 ${invalid ? 'border-rose-500' : ''}`} onChange={(event) => { setEntry(event.target.value); setInvalid(false) }} />
            <button type="submit" disabled={!entry.trim()} className="flex items-center gap-1.5 rounded-md bg-accent-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-accent-500 disabled:opacity-40"><Plus size={16} /> {t('Allow')}</button>
          </div>
          {invalid
            ? <p className="text-xs text-rose-400">{kind === 'domain' ? t('This is not a valid domain name.') : t('This is not a valid web address.')}</p>
            : preview && preview !== entry.trim() && <p className="text-xs text-slate-500">{t('It will be saved as {value}', { value: preview })}</p>}
        </form>

        <div className="grid gap-2">
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input type="search" value={filter} aria-label={t('Search')} placeholder={t('Search pages and domains')} className={`${fieldClass} pl-9`} onChange={(event) => setFilter(event.target.value)} />
          </div>
          <p className="text-xs text-slate-500">{filter.trim() ? t('{shown} of {total} shown', { shown: shown.length, total }) : t('{domains} domains, {pages} pages', { domains: access.domains.length, pages: access.pages.length })}</p>
          {shown.length ? (
            <ul className="grid max-h-[50vh] gap-1 overflow-y-auto pr-1">
              {shown.map(([entryKind, value]) => (
                <li key={`${entryKind}:${value}`} className="flex items-center gap-2 rounded-md bg-slate-800/60 px-2 py-1.5 text-sm">
                  <span className="w-16 shrink-0 text-xs text-slate-500">{entryKind === 'domain' ? t('Domain') : t('Page')}</span>
                  <span className="min-w-0 flex-1 truncate text-slate-200" title={value}>{value}</span>
                  <button type="button" className={iconButton} title={t('Remove')} aria-label={t('Remove {name}', { name: value })} onClick={() => remove(entryKind, value)}><X size={16} /></button>
                </li>
              ))}
            </ul>
          ) : <p className="py-4 text-center text-sm text-slate-500">{total ? t('Nothing matches the search.') : t('None: the agent asks every time.')}</p>}
        </div>
      </div>
    </div>
  )
}
