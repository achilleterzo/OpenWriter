import { useContext, useRef } from 'react'
import { ChevronDown, Folder } from 'lucide-react'
import { ContextMenuContext } from './ContextMenu.jsx'
import { FOLDER_MARKS } from '../lib/folderMarks.js'
import { t } from '../i18n/index.js'

/**
 * La tendina del tipo di cartella, incassata nel campo di ricerca della Home: limita la ricerca alle cartelle segnate così. `counts`: { tipo: quante cartelle }
 * dove si sta cercando; si elencano solo quelli presenti. `first`: non ha la scelta degli spazi di lavoro alla sua sinistra.
 */
export default function SearchLabelSelector({ value, counts, onChange, first = false }) {
  const openMenu = useContext(ContextMenuContext)
  const button = useRef(null)
  const shown = FOLDER_MARKS.find((mark) => mark.id === value)
  const Icon = shown?.Icon || Folder
  const label = shown ? shown.label : t('All types')

  function open() {
    const rect = button.current.getBoundingClientRect()
    openMenu({
      x: rect.left,
      y: rect.bottom + 2,
      items: [
        { label: t('All types'), hint: shown ? undefined : '✓', bold: !shown, onClick: () => onChange('') },
        ...FOLDER_MARKS.filter((mark) => counts[mark.id]).map((mark) => ({ label: mark.label, hint: mark.id === value ? '✓' : String(counts[mark.id]), bold: mark.id === value, onClick: () => onChange(mark.id) })),
      ],
    })
  }

  return (
    <button
      ref={button}
      type="button"
      aria-haspopup="menu"
      title={t('Where to search: all the folders, or those of one type')}
      aria-label={`${t('Folder type')}: ${label}`}
      className={`flex min-w-0 max-w-[10rem] shrink items-center gap-1.5 border-r border-slate-700 px-2.5 py-2 text-xs transition hover:bg-slate-800 ${first ? 'rounded-l-lg' : ''} ${shown ? shown.color : 'text-slate-300'}`}
      onClick={open}
    >
      <Icon size={14} className="shrink-0" />
      <span className="truncate">{label}</span>
      <ChevronDown size={12} className="shrink-0 opacity-70" />
    </button>
  )
}
