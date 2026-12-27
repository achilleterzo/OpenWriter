import { useContext } from 'react'
import { ContextMenuContext } from './ContextMenu.jsx'
import { t } from '../i18n/index.js'

// Come negli editor, in basso a destra della barra di stato: il tipo di a capo (LF o CRLF) e la codifica (UTF-8 con o senza la firma BOM, UTF-16 o Windows-1252) del file di testo aperto.
// Un clic apre un menu sopra il pulsante; la scelta cambia come si salverà il file (conta come modifica anche a testo invariato).
const button = 'rounded px-1.5 py-0.5 text-slate-500 transition hover:text-accent-400 disabled:opacity-40 disabled:hover:text-slate-500'

const EOLS = [
  { value: 'lf', label: 'LF', description: 'Unix, macOS' },
  { value: 'crlf', label: 'CRLF', description: 'Windows' },
]
const ENCODINGS = [
  { encoding: 'utf8', bom: false, label: 'UTF-8' },
  { encoding: 'utf8', bom: true, label: 'UTF-8 BOM' },
]
// Le altre codifiche non si scelgono: compaiono solo se il file è già così, e da lì si può passare a UTF-8.
const OTHER_LABELS = { utf16le: 'UTF-16 LE', utf16be: 'UTF-16 BE', 'windows-1252': 'Windows-1252' }

export default function TextFormatStatus({ tab, onChange }) {
  const openMenu = useContext(ContextMenuContext)
  const readOnly = Boolean(tab.readOnly)
  const eol = tab.eol === 'crlf' ? 'crlf' : 'lf'
  const bom = Boolean(tab.bom)
  const encoding = tab.encoding || 'utf8'
  const own = OTHER_LABELS[encoding] ? { encoding, bom, label: OTHER_LABELS[encoding] } : null
  const choices = own ? [own, ...ENCODINGS] : ENCODINGS
  const isCurrent = (item) => item.encoding === encoding && (Boolean(OTHER_LABELS[encoding]) || item.bom === bom)

  const open = (event, items) => {
    const rect = event.currentTarget.getBoundingClientRect()
    // Il menu si apre sopra il pulsante: la barra sta in fondo alla finestra.
    openMenu({ x: rect.left, y: rect.top - 2, above: true, items })
  }
  const mark = (current) => (current ? '✓ ' : '    ')

  return (
    <span className="flex items-center gap-1">
      <button
        type="button"
        title={t('Line ending of the file (click to change)')}
        aria-haspopup="menu"
        disabled={readOnly}
        className={button}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => open(event, EOLS.map((item) => ({ label: `${mark(eol === item.value)}${item.label}`, hint: item.description, onClick: () => onChange({ eol: item.value }) })))}
      >{eol === 'crlf' ? 'CRLF' : 'LF'}</button>
      <button
        type="button"
        title={t('Encoding of the file (click to change). Some programs need the UTF-8 signature (BOM) to recognise it.')}
        aria-haspopup="menu"
        disabled={readOnly}
        className={button}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => open(event, choices.map((item) => ({ label: `${mark(isCurrent(item))}${item.label}`, onClick: () => onChange({ encoding: item.encoding, bom: item.bom }) })))}
      >{own ? own.label : bom ? 'UTF-8 BOM' : 'UTF-8'}</button>
    </span>
  )
}
