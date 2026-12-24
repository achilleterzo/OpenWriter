import { BookOpen, CodeXml, Contact, EyeOff, Feather, PencilRuler, Quote, Scale } from 'lucide-react'
import { t } from '../i18n/index.js'

// I segni che una cartella può avere (vedi electron/folder-marks.cjs): nel sottomenu dell'albero, accanto al nome come icone e nella tendina della ricerca.
export const FOLDER_MARKS = [
  { id: 'documentation', label: t('Documentation'), Icon: BookOpen, color: 'text-sky-400' },
  { id: 'adr', label: 'Decision Record', Icon: Scale, color: 'text-amber-400' },
  { id: 'design', label: t('Design'), Icon: PencilRuler, color: 'text-violet-400' },
  { id: 'source', label: t('Source code'), Icon: CodeXml, color: 'text-emerald-400' },
  { id: 'bibliography', label: t('Sources'), Icon: Quote, color: 'text-rose-400' },
  { id: 'manuscript', label: t('Manuscript'), Icon: Feather, color: 'text-orange-400' },
  { id: 'sheets', label: t('Reference sheets'), Icon: Contact, color: 'text-fuchsia-400' },
  { id: 'excluded', label: t('Excluded from search'), Icon: EyeOff, color: 'text-slate-500' },
]
